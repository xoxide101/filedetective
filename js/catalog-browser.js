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
  const STORE_BYTES = 'filebytes';
  const STORE_HIST_FOLDERS = 'historyFolders';
  const STORE_HIST_VIEWS = 'historyViews';
  const HIST_INDEX_MAX = 20000;
  const HIST_VIEWS_MAX = 600;
  const DEFAULT_KEY = 'fc-lib-default-browser';
  const TAG_KEY = 'fc-browser-tag';
  const TEXT_EXT = new Set('txt text md markdown csv tsv json jsonl xml html htm css scss js mjs cjs ts tsx jsx py rb php java c h cpp hpp cs go rs swift kt sh bash bat ps1 sql log ini cfg conf yaml yml toml env rst tex'.split(' '));
  const TEXT_LIMIT = 2 * 1024 * 1024;
  /* Files over this size are never read whole into browser storage (they can be over 4 GB). */
  const PERSIST_FILE_MAX = 256 * 1024 * 1024;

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
        try { req = indexedDB.open(IDB_NAME, 3); } catch (e) { reject(e); return; }
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains(STORE_DBS)) d.createObjectStore(STORE_DBS, { keyPath: 'slug' });
          if (!d.objectStoreNames.contains(STORE_HANDLES)) d.createObjectStore(STORE_HANDLES);
          if (!d.objectStoreNames.contains(STORE_BYTES)) d.createObjectStore(STORE_BYTES);
          if (!d.objectStoreNames.contains(STORE_HIST_FOLDERS)) d.createObjectStore(STORE_HIST_FOLDERS, { keyPath: 'id' });
          if (!d.objectStoreNames.contains(STORE_HIST_VIEWS)) d.createObjectStore(STORE_HIST_VIEWS, { keyPath: 'id' });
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
      if (req && typeof req.then === 'function') { req.then(resolve, reject); return; }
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
  /* Bytes of files added without a folder handle (Add files / Choose folder), so they still open after a reload. */
  const bytesKey = (slug, id, rel) => slug + ':' + id + ':' + rel;
  const putBytesRec = (key, buf) => idbReq(STORE_BYTES, 'readwrite', (s) => s.put(buf, key));
  const getBytesRec = (key) => idbReq(STORE_BYTES, 'readonly', (s) => s.get(key));
  async function deleteBytesPrefix(prefix) {
    try {
      await idbReq(STORE_BYTES, 'readwrite', (s) => new Promise((resolve, reject) => {
        const req = s.openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff\uffff'));
        req.onerror = () => reject(req.error);
        req.onsuccess = () => { const c = req.result; if (!c) { resolve(); return; } c.delete(); c.continue(); };
      }));
    } catch (e) { /* bytes store not available */ }
  }
  async function persistLibraryBytes(db, lib, files, onProgress) {
    const list = files || [];
    let done = 0;
    for (const x of list) {
      try {
        /* Very large files are not copied into browser storage: they stay in memory for this
           session or are read from the linked folder when opened. */
        if ((x.file.size || 0) <= PERSIST_FILE_MAX) {
          const buf = await x.file.arrayBuffer();
          await putBytesRec(bytesKey(db.slug, lib.id, x.rel), buf);
        }
      } catch (e) { /* file stays in memory for this session */ }
      done++;
      if (typeof onProgress === 'function') { try { onProgress({ phase: 'saving', done: done, total: list.length }); } catch (e) { /* ignore */ } }
    }
  }
  async function persistedFiles(db, lib) {
    const prefix = db.slug + ':' + lib.id + ':';
    const out = [];
    try {
      await idbReq(STORE_BYTES, 'readonly', (s) => new Promise((resolve, reject) => {
        const req = s.openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff\uffff'));
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const c = req.result;
          if (!c) { resolve(); return; }
          const rel = String(c.key).slice(prefix.length);
          const rec = db.files.find((f) => f.libraryId === lib.id && f.relPath === rel);
          const name = rel.slice(rel.lastIndexOf('/') + 1);
          out.push({ file: new File([c.value], name, { type: (rec && rec.mime) || '', lastModified: (rec && rec.mtimeMs) || Date.now() }), rel });
          c.continue();
        };
      }));
    } catch (e) { /* no saved bytes */ }
    return out;
  }

  function newDbRecord(slug, name) {
    return { slug, name, createdAt: Date.now(), updatedAt: Date.now(), tag: TAG, libraries: [], files: [], folders: [], pulls: {}, snapshots: [], nextId: 1 };
  }
  function nextId(db) { return db.nextId++; }
  const tempName = () => 'Temp — this browser (' + TAG + ')';
  /* The Temp store is the built-in browser database, not the primary (Master DB). */
  const tempSlug = () => 'browser-' + TAG.toLowerCase();
  function isTempDb(db) { return Boolean(db && db.slug === tempSlug()); }
  function dbOut(db, def) {
    const files = Array.isArray(db.files) ? db.files : [];
    return {
      slug: db.slug, name: db.name, path: 'Saved in this browser', browser: true, isDefault: db.slug === def, temp: isTempDb(db),
      sources: (db.libraries || []).length, files: files.length, bytes: files.reduce((s, f) => s + (Number(f.size) || 0), 0),
    };
  }
  async function ensureDefaultDb() {
    let dbs = await allDbs();
    let def = lsGet(DEFAULT_KEY, '');
    if (!dbs.length) {
      const rec = newDbRecord(tempSlug(), tempName());
      await putDb(rec);
      dbs = [rec];
      def = rec.slug;
      lsSet(DEFAULT_KEY, def);
    }
    if (!def || !dbs.some((d) => d.slug === def)) {
      const own = dbs.find((d) => d.slug === tempSlug());
      def = (own || dbs[0]).slug;
      lsSet(DEFAULT_KEY, def);
    }
    const defRec = dbs.find((d) => d.slug === def);
    if (defRec && /^My browser \([A-Za-z0-9-]+\)$/.test(String(defRec.name || ''))) {
      defRec.name = tempName();
      await putDb(defRec);
    }
    return { dbs, def };
  }
  async function resolveDb(slug) {
    const { dbs, def } = await ensureDefaultDb();
    const want = String(slug || def || '');
    const db = dbs.find((d) => d.slug === want) || dbs.find((d) => d.slug === def) || dbs[0];
    if (!db) throw err(404, 'Browser database not found.');
    if (!Array.isArray(db.snapshots)) db.snapshots = [];
    if (!Array.isArray(db.libraries)) db.libraries = [];
    if (!Array.isArray(db.files)) db.files = [];
    if (!Array.isArray(db.folders)) db.folders = [];
    const defDb = dbs.find((d) => d.slug === def) || db;
    return { db, dbs, def: defDb.slug, defRecord: defDb };
  }
  function listDatabaseOut(dbs, def) {
    return dbs.map((d) => dbOut(d, def)).sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0) || a.name.localeCompare(b.name));
  }
  function currentOut(db, def) { return { slug: db.slug, name: db.name, temp: isTempDb(db) }; }
  /* One database change at a time. Each change reads the whole database record, changes it and writes it back. */
  let dbWriteChain = Promise.resolve();
  function dbChange(fn) {
    const run = dbWriteChain.then(fn, fn);
    dbWriteChain = run.then(() => {}, () => {});
    return run;
  }
  /* Sources with a scan in progress in this page. A saved source that says "scanning" without one stopped early. */
  const activeScans = new Set();
  const scanKey = (db, lib) => db.slug + ':' + lib.id;
  /* Every scan says where it stands (2027-01-01): one event for the bottom scan bar, whoever started the scan.
     detail: { key, name, phase: reading|scanning|saving|done|error, done, total, folders, problems, reused, current, started, text, errors } */
  const scanState = new Map();
  function scanReport(db, lib, patch) {
    const key = scanKey(db, lib);
    const st = Object.assign(scanState.get(key) || { key, name: lib.name, started: Date.now(), done: 0, total: 0, folders: 0, problems: 0, reused: 0, errors: [] }, patch || {});
    scanState.set(key, st);
    if (st.phase === 'done' || st.phase === 'error') scanState.delete(key);
    try { window.dispatchEvent(new CustomEvent('fc-scan-progress', { detail: Object.assign({}, st, { errors: st.errors.slice(0, 20) }) })); } catch (e) { /* no window */ }
  }

  /* ---------- file scanning ---------- */
  async function readFileInfo(file, relPath, headOnly) {
    const name = file.name || relPath.slice(relPath.lastIndexOf('/') + 1);
    const ext = extOf(name);
    let bytes = new Uint8Array(0);
    try {
      if (file.size <= TEXT_LIMIT && !headOnly) bytes = new Uint8Array(await file.arrayBuffer());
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
    /* The quick fingerprint reads the END of the file too; on a cloud drive that downloads the whole file, so a very
       large folder leaves it to the duplicates job. */
    const qhash = !sha256 && !headOnly && window.FileCraftDupes ? await window.FileCraftDupes.quickHash(file) : '';
    return { name, relPath, ext, kind, mime, size: file.size || 0, mtimeMs: Math.round(file.lastModified || Date.now()), sha256, qhash, text, textSource, textState, textNote, ocr: false };
  }

  /* Walks every folder. A folder or file that cannot be read is noted in out.errors and the walk goes on
     (a cloud drive folder that is still syncing, a name the browser will not open), so one bad folder no longer stops the scan. */
  async function walkHandle(dir, prefix, out, onFound) {
    try {
      for await (const [name, entry] of dir.entries()) {
        const rel = prefix ? prefix + '/' + name : name;
        if (entry.kind === 'directory') { out.dirs.push(rel); await walkHandle(entry, rel, out, onFound); }
        else if (entry.kind === 'file') {
          if (/^FileCraft-.*\.filedb\.json$/i.test(name)) continue;
          try { const file = await entry.getFile(); out.files.push({ file, rel }); }
          catch (e) { out.errors.push(rel + ': ' + ((e && e.message) || e)); }
        }
        if (typeof onFound === 'function') { try { onFound(out.files.length, out.dirs.length, rel, out.errors.length); } catch (e) { /* ignore */ } }
      }
    } catch (e) { out.errors.push((prefix || dir.name || 'folder') + '/: folder could not be read · ' + ((e && e.message) || e)); }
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
  async function scanInto(db, lib, files, dirs, onProgress, extraErrors) {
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
    /* Files already in the catalog with the same path, size and date are kept as they are: a rescan, or the rest of a
       scan that stopped, only reads what is new or changed. Progress is saved every few seconds (a checkpoint), so a
       page refresh or a crash keeps what was read and Rescan carries on from there. */
    const old = new Map(db.files.filter((f) => f.libraryId === lib.id).map((f) => [f.relPath, f]));
    const errors = (extraErrors || []).slice();
    const recs = [], seen = new Set();
    let done = 0, reused = 0, lastSave = Date.now();
    const others = () => db.files.filter((f) => f.libraryId !== lib.id);
    const checkpoint = async () => {
      const rest = Array.from(old.values()).filter((f) => !seen.has(f.relPath));
      db.folders = db.folders.filter((f) => f.libraryId !== lib.id).concat(Array.from(folderMap.values()));
      db.files = others().concat(recs, rest);
      lib.fileCount = recs.length + rest.length; lib.totalBytes = recs.concat(rest).reduce((s, f) => s + (f.size || 0), 0); lib.folderCount = folderMap.size;
      lib.scanDone = done; lib.scanTotal = files.length; lib.updatedAt = Date.now();
      lib.deepLeft = recs.concat(rest).filter((f) => f.deep === false).length;   // files listed but not opened yet
      await putDb(db);
      lastSave = Date.now();
    };
    /* Two scans. 1) The file scan: every folder and file from the folder listing alone (name, folder, size, date, a
       kind from the name), saved at once, so the whole tree is kept even if the page is closed a second later.
       2) The deep scan: each file is opened to tell what it really is, read text and a fingerprint; saved as it goes,
       and a later Rescan carries on with the files not yet read (deep: false). */
    const quick = (it) => {
      const name = it.rel.slice(it.rel.lastIndexOf('/') + 1);
      let kind = 'other', mime = 'application/octet-stream';
      try { const I = window.FileCraftIdentify; const info = I && I.identify ? I.identify(new Uint8Array(0), name) : null; if (info) { kind = info.kind || kind; mime = info.mime || mime; } } catch (e) { /* by name only */ }
      return { name, relPath: it.rel, ext: extOf(name), kind, mime, size: it.file.size || 0, mtimeMs: Math.round(it.file.lastModified || Date.now()), sha256: null, qhash: '', text: '', textSource: 'none', textState: 'pending', textNote: 'Not read yet.', ocr: false, deep: false };
    };
    const place = (rec, rel) => {
      const i = rel.lastIndexOf('/');
      rec.folderRel = i >= 0 ? rel.slice(0, i) : '';
      rec.folderId = folderMap.has(rec.folderRel) ? folderMap.get(rec.folderRel).id : 0;
      rec.libraryId = lib.id; rec.libraryName = lib.name;
      rec.textChars = (rec.text || '').length; rec.note = rec.textNote || '';
    };
    const byRel = new Map();
    for (const it of files) {
      const was = old.get(it.rel);
      let rec;
      if (was && Number(was.size) === Number(it.file.size || 0) && Math.abs(Number(was.mtimeMs || 0) - Math.round(it.file.lastModified || 0)) < 2000) { rec = was; reused++; }
      else { rec = quick(it); rec.id = was ? was.id : nextId(db); }
      place(rec, it.rel);
      recs.push(rec); seen.add(it.rel); byRel.set(it.rel, it);
    }
    done = 0;
    lib.listed = files.length; lib.listedFolders = folderMap.size; lib.listedAt = Date.now();   // what the Save List checks against
    await checkpoint();   // the file scan is saved before anything is opened
    scanReport(db, lib, { phase: 'listed', done: recs.length, total: files.length, folders: folderMap.size, reused, problems: errors.length, errors,
      text: lib.name + ': file scan saved · ' + recs.length.toLocaleString('en-US') + ' files in ' + folderMap.size.toLocaleString('en-US') + ' folders. Deep scan next.' });
    const todo = recs.filter((r) => r.deep === false);
    let deepDone = 0;
    scanReport(db, lib, { phase: 'scanning', deep: true, done: 0, total: todo.length, folders: folderMap.size, problems: errors.length, errors });
    for (const rec of todo) {
      const it = byRel.get(rec.relPath);
      try {
        /* One slow file (a cloud drive fetching it) never stops the scan: after 15 seconds it is left for later
           (deep stays false, so the next Rescan tries it again) and the scan goes on. */
        let timer;
        const info = await Promise.race([
          readFileInfo(it.file, it.rel, lib.headOnly),
          new Promise((ok) => { timer = setTimeout(() => ok(null), 15000); }),
        ]);
        clearTimeout(timer);
        if (info) Object.assign(rec, info, { id: rec.id, deep: true });
        else { rec.textNote = 'Slow to read (cloud drive?): left for later.'; errors.push(it.rel + ': slow to read, left for later'); }
      } catch (e) { errors.push(it.rel + ': ' + ((e && e.message) || e)); rec.deep = true; rec.textState = 'error'; rec.textNote = 'Could not be read.'; }
      place(rec, it.rel);
      deepDone++; done = deepDone;
      if (typeof onProgress === 'function') { try { onProgress({ phase: 'scanning', done: deepDone, total: todo.length }); } catch (e) { /* ignore */ } }
      if (deepDone % (lib.headOnly ? 5 : 25) === 0 || deepDone === todo.length || Date.now() - lastSave > 1000) scanReport(db, lib, { phase: 'scanning', deep: true, done: deepDone, total: todo.length, reused, current: it.rel, problems: errors.length, errors });
      if (Date.now() - lastSave > 4000) await checkpoint();
    }
    db.folders = db.folders.filter((f) => f.libraryId !== lib.id).concat(Array.from(folderMap.values()));
    db.files = others().concat(recs);
    delete lib.scanDone; delete lib.scanTotal;
    lib.lastScan = { at: Date.now(), files: recs.length, folders: folderMap.size, reused, removed: Array.from(old.keys()).filter((k) => !seen.has(k)).length, problems: errors.length, errors: errors.slice(0, 50) };
    lib.status = 'ready'; lib.error = ''; lib.lastScanAt = Date.now();
    lib.fileCount = recs.length; lib.totalBytes = recs.reduce((s, f) => s + (f.size || 0), 0);
    lib.folderCount = folderMap.size; lib.textFiles = recs.filter((f) => f.textChars > 0).length; lib.ocrFiles = 0;
    lib.updatedAt = Date.now();
    return recs.length;
  }

  function snapshot(db, lib) {
    const libFiles = db.files.filter((f) => f.libraryId === lib.id);
    const files = libFiles.map((f) => ({ id: f.id, folderRel: f.folderRel, name: f.name, relPath: f.relPath, ext: f.ext, kind: f.kind, mime: f.mime, size: Number(f.size) || 0, mtimeMs: Number(f.mtimeMs) || 0, sha256: f.sha256 || null, textSource: f.textSource, textState: f.textState, textChars: f.textChars || 0, textNote: f.textNote || '', text: f.text || '' }));
    /* Folder tree sizes: every folder row stores its file count and total bytes. */
    const folders = db.folders.filter((f) => f.libraryId === lib.id).map((f) => {
      const prefix = String(f.relPath || '') + '/';
      let fileCount = 0, totalBytes = 0;
      for (const x of libFiles) {
        if (String(x.relPath || '').indexOf(prefix) === 0) { fileCount++; totalBytes += Number(x.size) || 0; }
      }
      return { relPath: f.relPath, parentRel: f.parentRel, name: f.name, depth: f.depth, fileCount, totalBytes };
    });
    const totalBytes = libFiles.reduce((s, f) => s + (Number(f.size) || 0), 0);
    return JSON.stringify({
      app: 'filecraft', format: 'filecraft-browser-db', version: 1, savedAt: new Date().toISOString(), browserTag: TAG,
      database: { slug: db.slug, name: db.name },
      library: { name: lib.name, slug: lib.slug, kind: lib.kind, rootPath: lib.rootPath, fileCount: libFiles.length, totalBytes, folderCount: folders.length, lastScanAt: lib.lastScanAt },
      folders, files,
    }, null, 1);
  }
  async function writeDbFile(db, lib, handle) {
    if (lib && lib.readOnly) return false;   // recorded from the Explorer: the user's folder is never written to
    if (!handle) return false;
    const ok = await ensurePerm(handle, 'readwrite');
    if (!ok) { lib.dbError = 'Write access to the folder was not allowed.'; return false; }
    const fileName = lib.dbFile || dbFileName(db);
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
  /* Folders Chrome must be asked about again (after a reload it forgets a granted folder until asked). */
  async function accessNeeded(dbSlug) {
    const { db } = await resolveDb(dbSlug);
    const out = [];
    for (const lib of db.libraries) {
      const h = await handleForLib(db, lib);
      if (!h || !h.queryPermission) continue;
      try { if ((await h.queryPermission({ mode: 'read' })) !== 'granted') out.push(lib.name); } catch (e) { out.push(lib.name); }
    }
    return out;
  }
  /* Reconnect: give a recorded source its link to the real folder again (picked by the person), read only.
     The folder must be the same one: same name, and a sample of recorded files found at the same paths with the
     same sizes. Nothing is rescanned and nothing is written into the folder. */
  async function reconnect(dbSlug, libId, handle) {
    const { db } = await resolveDb(dbSlug);
    const lib = db.libraries.find((l) => l.id === Number(libId));
    if (!lib) throw err(404, 'Source not found.');
    if (!handle || handle.kind !== 'directory') throw err(400, 'Pick a folder.');
    if (!(await ensurePerm(handle, 'read'))) throw err(403, 'Read access to the folder was not allowed.');
    const recs = db.files.filter((f) => f.libraryId === lib.id && f.size > 0);
    const sample = [];
    const step = Math.max(1, Math.floor(recs.length / 24));
    for (let i = 0; i < recs.length && sample.length < 24; i += step) sample.push(recs[i]);
    let hit = 0;
    for (const f of sample) {
      try {
        const parts = f.relPath.split('/');
        let dir = handle;
        for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i]);
        const file = await (await dir.getFileHandle(parts[parts.length - 1])).getFile();
        if (Number(file.size) === Number(f.size)) hit++;
      } catch (e) { /* not there */ }
    }
    const need = Math.max(1, Math.ceil(sample.length * 0.8));
    if (hit < need) throw err(409, 'That does not look like “' + lib.name + '”: only ' + hit + ' of ' + sample.length + ' recorded files were found there with the same size. Pick the folder that holds these files.');
    lib.handleKey = db.slug + ':' + lib.id;
    lib.readOnly = true; lib.dbFile = '';
    handles.set(lib.handleKey, handle);
    try { await putHandleRec(lib.handleKey, handle); } catch (e) { /* kept for this page */ }
    lib.note = '';
    lib.updatedAt = Date.now();
    await putDb(db);
    return { ok: true, name: lib.name, checked: sample.length, found: hit, nameMatch: handle.name === lib.name };
  }
  /* Sources with no link to their folder and no copies kept: their files cannot open after a reload until reconnected. */
  async function unlinked(dbSlug) {
    const { db } = await resolveDb(dbSlug);
    const out = [];
    for (const lib of db.libraries) {
      if (lib.source === 'pull' || lib.handleKey) continue;
      if (memoryFiles.has(db.slug + ':' + lib.id)) continue;
      if (lib.copies === 'none' || lib.headOnly || lib.readOnly) out.push({ id: lib.id, name: lib.name });
    }
    return out;
  }
  /* Must run from a click: asks Chrome once per folder (read only). */
  async function allowAccess(dbSlug) {
    const { db } = await resolveDb(dbSlug);
    let ok = 0, asked = 0;
    for (const lib of db.libraries) {
      const h = await handleForLib(db, lib);
      if (!h || !h.queryPermission) continue;
      asked++;
      if (await ensurePerm(h, 'read')) ok++;
    }
    return { ok, asked };
  }
  function dbFileName(db) { return 'FileCraft-' + slugify(db.name) + '-' + TAG + '.filedb.json'; }
  /* Auto-save: write the database file into every linked folder of this database. */
  async function autoSaveFolderFiles(db) {
    let files = 0; const errors = [];
    for (const lib of db.libraries || []) {
      if (lib.source === 'pull' || lib.readOnly) continue;   // a folder recorded from the Explorer is never written to
      const h = await handleForLib(db, lib);
      if (!h) continue;
      try {
        if (await writeDbFile(db, lib, h)) files++;
        else errors.push(lib.name + ': ' + (lib.dbError || 'could not write the database file.'));
      } catch (e) { lib.dbError = (e && e.message) || String(e); errors.push(lib.name + ': ' + lib.dbError); }
    }
    return { files, errors };
  }

  /* Copies of the files in browser storage, so a chosen (not linked) folder can be rescanned after a reload. Only when
     they fit: the browser says how much room this site has. Too big (an eBook or film collection) → no copies, and
     the source says to link the folder instead, which reads the files on disk every time. */
  async function keepCopies(db, lib, files, onProgress) {
    const need = files.reduce((s, x) => s + ((x.file.size || 0) <= PERSIST_FILE_MAX ? (x.file.size || 0) : 0), 0);
    let free = Infinity;
    try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); free = (e.quota || 0) - (e.usage || 0); } } catch (e) { /* unknown: try */ }
    if (need > free * 0.9) {
      lib.copies = 'none';
      lib.note = 'Too big to keep copies in browser storage (' + Math.round(need / 1048576).toLocaleString('en-US') + ' MB needed, ' + Math.round(free / 1048576).toLocaleString('en-US') + ' MB free). It is indexed for now; use Link folder so Rescan can read it from disk.';
      return;
    }
    scanReport(db, lib, { phase: 'saving', done: 0, total: files.length });
    let n = 0;
    await persistLibraryBytes(db, lib, files, (p) => { if (typeof onProgress === 'function') { try { onProgress(p); } catch (e) { /* ignore */ } } if (++n % 25 === 0) scanReport(db, lib, { phase: 'saving', done: p.done, total: p.total }); });
    lib.copies = 'kept';
  }
  function scanDone(db, lib) {
    const s = lib.lastScan || {};
    scanReport(db, lib, { phase: 'done', done: s.files || lib.fileCount || 0, total: s.files || lib.fileCount || 0, folders: s.folders || lib.folderCount || 0, reused: s.reused || 0, problems: s.problems || 0, errors: s.errors || [],
      text: (lib.name + ': ' + (s.files || 0).toLocaleString('en-US') + ' files in ' + (s.folders || 0).toLocaleString('en-US') + ' folders') + (s.reused ? ' · ' + s.reused.toLocaleString('en-US') + ' unchanged' : '') + (s.removed ? ' · ' + s.removed + ' gone' : '') + (s.problems ? ' · ' + s.problems + ' could not be read' : ' · all read') + (lib.note ? ' · ' + lib.note : '') });
  }

  async function addFolderFromHandle(handle, dbSlug, onProgress) {
    const { db } = await resolveDb(dbSlug);
    if (!(await ensurePerm(handle, 'read'))) throw err(403, 'Read access to the folder was not allowed.');
    for (const other of db.libraries) {
      const h = await handleForLib(db, other);
      let same = false;
      try { same = Boolean(h) && await handle.isSameEntry(h); } catch (e) { /* treat as a different folder */ }
      if (same) throw err(409, 'That folder is already in database "' + db.name + '" as "' + other.name + '". Not added again.');
    }
    const walked = { files: [], dirs: [], errors: [] };
    const tmp = { slug: db.slug }, tl = { id: 'new:' + handle.name, name: handle.name };
    let shown = 0;
    const onFound = (n, d, rel, bad) => {
      if (typeof onProgress === 'function') { try { onProgress({ phase: 'reading', done: n, total: 0 }); } catch (e) { /* ignore */ } }
      if (Date.now() - shown > 250) { shown = Date.now(); scanReport(tmp, tl, { phase: 'reading', done: n, folders: d, current: rel, problems: bad }); }
    };
    await walkHandle(handle, '', walked, onFound);
    scanReport(tmp, tl, { phase: 'done', done: walked.files.length, folders: walked.dirs.length });
    /* A very large folder (thousands of files, or more than 400 MB): read only the start of each file, enough to tell
       what it is, so a collection on a cloud drive is recorded in minutes, not hours. */
    const bytes = walked.files.reduce((t, x) => t + ((x.file && x.file.size) || 0), 0);
    walked.indexOnly = walked.files.length > 4000 || bytes > 400 * 1024 * 1024;
    return addLibrary(db, handle.name, walked, handle, onProgress);
  }
  /* Leave out files this database already holds. */
  async function newFilesOnly(db, files, replaceLibId) {
    const D = window.FileCraftDupes;
    if (!D) return files;
    const bySize = new Map();
    for (const f of db.files) {
      if (replaceLibId && f.libraryId === replaceLibId) continue;
      if (!bySize.has(f.size)) bySize.set(f.size, []);
      bySize.get(f.size).push(f);
    }
    const out = [];
    for (const it of files) {
      const same = bySize.get(it.file.size);
      if (same) {
        const info = await readFileInfo(it.file, it.rel);
        if (same.some((f) => D.sameFile(info, f))) continue;
      }
      out.push(it);
    }
    return out;
  }
  async function addFolderFromFiles(sourceName, entries, dbSlug, onProgress, opts) {
    const { db } = await resolveDb(dbSlug);
    let files = (entries.files || []).map((x) => ({ file: x.file, rel: String(x.rel || x.file.name).replace(/\\/g, '/').replace(/^\/+/, '') })).filter((x) => x.rel && !/^FileCraft-.*\.filedb\.json$/i.test(x.rel.split('/').pop()));
    if (!files.length && !(entries.dirs || []).length) throw err(400, 'That folder has no files.');
    const offered = files.length;
    /* A folder recorded from the Explorer keeps EVERY file: the file scan never opens files to look for duplicates
       (that is its own job later, over the saved database). Other adds still skip files already in the database. */
    if (!(opts && opts.keepAll)) files = await newFilesOnly(db, files, opts && opts.replaceLibId);
    if (offered && !files.length) throw err(409, (offered === 1 ? 'That file is' : 'All ' + offered + ' files are') + ' already in database "' + db.name + '". Not added again.');
    const walked = { files, dirs: (entries.dirs || []).map((d) => String(d).replace(/^\/+|\/+$/g, '')).filter(Boolean), errors: [], indexOnly: !!(opts && opts.indexOnly) };
    for (const d of dirsFromFiles(files)) if (!walked.dirs.includes(d)) walked.dirs.push(d);
    /* opts.handle: the real folder's link (a folder dropped on a secure page): kept so the files open after a reload,
       read only: nothing is ever written into that folder. */
    const lib = await addLibrary(db, sourceName || 'Chosen folder', walked, (opts && opts.handle) || null, onProgress, !!(opts && opts.handle));
    return Object.assign(lib, { skippedDupes: offered - files.length });
  }
  function makeLibRecord(db, name, handle) {
    const base = slugify(name) || 'folder';
    let slug = base;
    for (let i = 2; db.libraries.some((l) => l.slug === slug); i++) slug = base + '-' + i;
    const id = nextId(db);
    return {
      id, name, slug, kind: 'folder', source: 'browser', rootPath: handle ? handle.name : name, ocr: false,
      status: 'scanning', createdAt: Date.now(), updatedAt: Date.now(), lastScanAt: null, error: '',
      fileCount: 0, totalBytes: 0, folderCount: 0, textFiles: 0, ocrFiles: 0,
      handleKey: handle ? (db.slug + ':' + id) : '', dbFile: '', dbError: '',
    };
  }
  async function addLibrary(db, name, walked, handle, onProgress, readOnly) {
    const lib = makeLibRecord(db, name, handle);
    if (readOnly) { lib.readOnly = true; lib.dbFile = ''; }
    if (walked.indexOnly) lib.headOnly = true;
    if (handle) {
      lib.dbFile = readOnly ? '' : dbFileName(db);
      handles.set(lib.handleKey, handle);
      try { await putHandleRec(lib.handleKey, handle); } catch (e) { /* handle kept in memory */ }
    } else {
      memoryFiles.set(db.slug + ':' + lib.id, walked.files);
    }
    db.libraries.push(lib);
    activeScans.add(scanKey(db, lib));
    try {
      /* Save the source first, so a page refresh during a long scan keeps it. */
      await putDb(db);
      /* Index first (names, folders, kinds, hashes), saved as it goes; copies of the bytes come after, so a big folder
         shows its files long before every byte is copied. */
      try {
        await scanInto(db, lib, walked.files, walked.dirs, onProgress, walked.errors);
      } catch (e) {
        lib.status = 'error'; lib.error = (e && e.message) || String(e) || 'Could not scan the folder.';
        await putDb(db);
        scanReport(db, lib, { phase: 'error', text: lib.error });
        throw e;
      }
      await putDb(db);
      /* Index only (a folder added in the Explorer): every folder and file is recorded, no bytes copied into the browser. */
      if (!handle && walked.indexOnly) { lib.copies = 'none'; lib.note = 'Index of every folder and file. The files open while this tab is open; add the folder again after a reload to open them.'; }
      else if (!handle) await keepCopies(db, lib, walked.files, onProgress);
      if (handle) await autoSaveFolderFiles(db);
      await putDb(db);
      scanDone(db, lib);
    } finally { activeScans.delete(scanKey(db, lib)); }
    return libOut(db, lib);
  }

  /* ---------- FileCraft database files found in a folder root ---------- */
  /* Read a FileCraft database file's text and return a small summary for the dialog. */
  function parseDbFile(text) {
    let data;
    try { data = JSON.parse(String(text || '')); } catch (e) { return null; }
    if (!data || data.app !== 'filecraft') return null;
    let libs = null, kind = '';
    if (data.format === 'filecraft-browser-db' && Array.isArray(data.files)) {
      kind = 'folder';
      libs = [{
        name: (data.library && data.library.name) || (data.database && data.database.name) || 'Folder',
        lastScanAt: (data.library && data.library.lastScanAt) || 0,
        files: data.files.map((f) => ({ relPath: normRel(f.relPath || f.name || ''), size: Number(f.size) || 0, mtimeMs: Number(f.mtimeMs) || 0 })).filter((f) => f.relPath),
      }];
    } else if (data.format === 'filecraft-browser-master' && Array.isArray(data.libraries)) {
      kind = 'master';
      libs = data.libraries.map((l) => ({
        name: l.name || 'Source',
        lastScanAt: l.lastScanAt || 0,
        files: (data.files || []).filter((f) => Number(f.libraryId) === Number(l.id)).map((f) => ({ relPath: normRel(f.relPath || f.name || ''), size: Number(f.size) || 0, mtimeMs: Number(f.mtimeMs) || 0 })).filter((f) => f.relPath),
      }));
    }
    if (!libs) return null;
    libs = libs.filter((l) => l.files.length || l.name);
    if (!libs.length) return null;
    let fileCount = 0, totalBytes = 0;
    for (const l of libs) {
      l.fileCount = l.files.length;
      l.totalBytes = l.files.reduce((s, f) => s + (f.size || 0), 0);
      fileCount += l.fileCount; totalBytes += l.totalBytes;
    }
    return { kind, format: data.format, databaseName: (data.database && data.database.name) || '', savedAt: data.savedAt || '', libraries: libs, fileCount, totalBytes };
  }
  /* Look for a FileCraft folder database file in the root of a linked folder. */
  async function readFolderDbFile(handle) {
    if (!handle || typeof handle.entries !== 'function') return null;
    const found = [];
    try {
      for await (const [name, entry] of handle.entries()) {
        if (entry.kind !== 'file' || !/^FileCraft-.*\.filedb\.json$/i.test(name)) continue;
        found.push([name, entry]);
      }
    } catch (e) { return null; }
    for (const [name, entry] of found) {
      try {
        const file = await entry.getFile();
        const text = await file.text();
        const parsed = parseDbFile(text);
        if (parsed) return { fileName: name, text, parsed, modified: file.lastModified || 0 };
      } catch (e) { /* try the next database file */ }
    }
    return null;
  }
  /* File names, sizes and dates in a linked folder (for the new/changed/missing counts). */
  async function folderFileList(handle) {
    if (!handle) return [];
    if (!(await ensurePerm(handle, 'read'))) throw err(403, 'Read access to the folder was not allowed.');
    const walked = { files: [], dirs: [], errors: [] };
    await walkHandle(handle, '', walked);
    return walked.files.map((x) => ({ rel: x.rel, size: x.file.size || 0, mtimeMs: Math.round(x.file.lastModified || 0) }));
  }
  function folderDbData(text) {
    let data;
    try { data = JSON.parse(String(text || '')); } catch (e) { throw err(400, 'The database file is not valid JSON.'); }
    if (!data || data.app !== 'filecraft' || data.format !== 'filecraft-browser-db' || !Array.isArray(data.files)) throw err(400, 'That file is not a FileCraft folder database.');
    return data;
  }
  /* Fill a library from a folder database file: as saved, plus new files, or a full refresh scan. */
  async function applyFolderDb(db, lib, data, folderFiles, opts, dirList) {
    const o = opts || {};
    const wantRescan = Boolean(o.rescan);
    const wantAdd = !wantRescan && o.addNew !== false;
    const folderMap = new Map((folderFiles || []).map((x) => [x.rel, x]));
    const dbRels = new Set();
    const dbRecs = [];
    for (const f of data.files || []) {
      const rel = normRel(f.relPath || f.name || '');
      if (!rel || dbRels.has(rel)) continue;
      dbRels.add(rel);
      dbRecs.push(Object.assign({}, f, { relPath: rel }));
    }
    const newOnes = (folderFiles || []).filter((x) => !dbRels.has(x.rel));
    const missing = dbRecs.filter((f) => !folderMap.has(f.relPath));
    let changed = 0;
    for (const f of dbRecs) {
      const ent = folderMap.get(f.relPath);
      if (ent && ((Number(f.size) || 0) !== (ent.file.size || 0) || Math.abs((Number(f.mtimeMs) || 0) - Math.round(ent.file.lastModified || 0)) > 2000)) changed++;
    }
    const dirs = (dirList && dirList.length) ? dirList : dirsFromFiles(folderFiles || []);
    if (wantRescan) {
      await scanInto(db, lib, folderFiles || [], dirs);
      return { added: newOnes.length, changed, removed: missing.length, kept: dbRecs.length - missing.length, total: lib.fileCount, refreshed: true };
    }
    const relFolderIds = new Map();
    const folders = [];
    const ensureFolder = (rel) => {
      let cur = normRel(rel);
      const chain = [];
      while (cur) { if (!relFolderIds.has(cur)) chain.unshift(cur); const i = cur.lastIndexOf('/'); cur = i >= 0 ? cur.slice(0, i) : ''; }
      for (const p of chain) {
        if (!relFolderIds.has(p)) {
          const nfo = { id: nextId(db), libraryId: lib.id, relPath: p, parentRel: p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '', name: p.slice(p.lastIndexOf('/') + 1), depth: p.split('/').length };
          relFolderIds.set(p, nfo.id); folders.push(nfo);
        }
      }
    };
    for (const fo of data.folders || []) { const rel = normRel(fo.relPath); if (rel) ensureFolder(rel); }
    for (const d of dirs || []) { const rel = normRel(d); if (rel) ensureFolder(rel); }
    const recs = [];
    for (const f of dbRecs) {
      const name2 = f.name || f.relPath.slice(f.relPath.lastIndexOf('/') + 1);
      const folderRel = f.folderRel != null ? normRel(f.folderRel) : (f.relPath.includes('/') ? f.relPath.slice(0, f.relPath.lastIndexOf('/')) : '');
      if (folderRel) ensureFolder(folderRel);
      const txt = String(f.text || '');
      recs.push(Object.assign({}, f, {
        id: nextId(db), libraryId: lib.id, libraryName: lib.name, relPath: f.relPath, name: name2,
        ext: f.ext || extOf(name2), kind: f.kind || 'other', mime: f.mime || 'application/octet-stream',
        size: Number(f.size) || 0, mtimeMs: Number(f.mtimeMs) || 0, sha256: f.sha256 || null,
        folderRel, folderId: relFolderIds.get(folderRel) || 0,
        text: txt, textSource: f.textSource || (txt ? 'text' : 'none'), textState: f.textState || (txt ? 'ok' : 'none'),
        textNote: f.textNote || '', textChars: txt.length, note: f.textNote || '', ocr: false,
      }));
    }
    let added = 0;
    if (wantAdd) {
      for (const ent of newOnes) {
        const rec = await readFileInfo(ent.file, ent.rel);
        const i = ent.rel.lastIndexOf('/');
        rec.folderRel = i >= 0 ? ent.rel.slice(0, i) : '';
        if (rec.folderRel) ensureFolder(rec.folderRel);
        rec.folderId = relFolderIds.get(rec.folderRel) || 0;
        rec.libraryId = lib.id; rec.libraryName = lib.name; rec.id = nextId(db);
        rec.textChars = (rec.text || '').length; rec.note = rec.textNote || '';
        recs.push(rec); added++;
      }
    }
    db.folders = db.folders.filter((x) => x.libraryId !== lib.id).concat(folders);
    db.files = db.files.filter((x) => x.libraryId !== lib.id).concat(recs);
    lib.fileCount = recs.length; lib.totalBytes = recs.reduce((s, f) => s + (Number(f.size) || 0), 0);
    lib.folderCount = folders.length; lib.textFiles = recs.filter((f) => (f.text || '').length > 0).length; lib.ocrFiles = 0;
    lib.status = 'ready'; lib.error = '';
    lib.lastScanAt = (data.library && data.library.lastScanAt) || Date.now(); lib.updatedAt = Date.now();
    return { added, changed: 0, removed: 0, kept: dbRecs.length, total: recs.length, refreshed: false };
  }
  /* Use a folder database file chosen with the folder chooser (copied files, no handle). */
  async function useFolderDatabaseFromFiles(filesEntries, dirs, sourceName, text, dbSlug, opts) {
    const { db } = await resolveDb(dbSlug);
    const data = folderDbData(text);
    const files = (filesEntries || []).map((x) => ({ file: x.file, rel: String(x.rel || x.file.name).replace(/\\/g, '/').replace(/^\/+/, '') })).filter((x) => x.rel && !/^FileCraft-.*\.filedb\.json$/i.test(x.rel.split('/').pop()));
    const lib = makeLibRecord(db, (data.library && data.library.name) || sourceName || 'Folder', null);
    lib.rootPath = sourceName || 'Folder';
    db.libraries.push(lib);
    activeScans.add(scanKey(db, lib));
    let counts;
    try {
      /* Keep the source when the page refreshes during a long load. */
      await putDb(db);
      counts = await applyFolderDb(db, lib, data, files, opts, dirs);
      const indexed = new Set(db.files.filter((f) => f.libraryId === lib.id).map((f) => f.relPath));
      const keep = files.filter((x) => indexed.has(x.rel));
      memoryFiles.set(db.slug + ':' + lib.id, keep);
      await persistLibraryBytes(db, lib, keep);
      await putDb(db);
    } finally { activeScans.delete(scanKey(db, lib)); }
    return Object.assign(libOut(db, lib), { loaded: counts });
  }
  /* Use a folder database file found in a linked folder; the updated database file is written back into the folder. */
  async function useFolderDatabase(handle, dbFile, text, dbSlug, opts) {
    const { db } = await resolveDb(dbSlug);
    if (!(await ensurePerm(handle, 'readwrite'))) throw err(403, 'Write access to the folder was not allowed.');
    const data = folderDbData(text);
    const walked = { files: [], dirs: [], errors: [] };
    await walkHandle(handle, '', walked);
    const lib = makeLibRecord(db, (data.library && data.library.name) || handle.name, handle);
    lib.rootPath = handle.name;
    lib.dbFile = String(dbFile || dbFileName(db));
    handles.set(lib.handleKey, handle);
    try { await putHandleRec(lib.handleKey, handle); } catch (e) { /* handle kept in memory */ }
    db.libraries.push(lib);
    activeScans.add(scanKey(db, lib));
    let counts;
    try {
      /* Keep the source when the page refreshes during a long load. */
      await putDb(db);
      counts = await applyFolderDb(db, lib, data, walked.files, opts, walked.dirs);
      await autoSaveFolderFiles(db);
      await putDb(db);
    } finally { activeScans.delete(scanKey(db, lib)); }
    return Object.assign(libOut(db, lib), { loaded: counts, dbFile: lib.dbFile });
  }

  /* ---------- Save List: each stage of a source, shown done only after a check ---------- */
  const BOOK_EXT = new Set(['epub', 'pdf', 'mobi', 'azw', 'azw3', 'kfx', 'fb2', 'djvu', 'djv', 'cbz', 'cbr', 'cb7', 'cbt', 'cba']);
  /* One key per book across formats: the file name without its type, dates, format words and punctuation. */
  function bookKeyOf(name) {
    return String(name || '').toLowerCase()
      .replace(/\.[a-z0-9]{2,5}$/, '')
      .replace(/-?\d{4}-\d{2}-\d{2}t\d{2}-\d{2}-\d{2}z?/g, ' ')
      .replace(/[\s_.(\[-]*(epub|pdf|mobi|azw3?|kfx|cbz|cbr|ebook|e-book|retail|scan)[\s_.)\]-]*$/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }
  const slRunning = new Set();
  function saveList(db, lib) {
    const recs = db.files.filter((f) => f.libraryId === lib.id);
    const folders = db.folders.filter((f) => f.libraryId === lib.id);
    const scanning = activeScans.has(scanKey(db, lib));
    const since = lib.listedAt || lib.lastScanAt || 0;
    const fresh = (t) => !!t && t >= since;
    const n = (v) => Number(v || 0).toLocaleString('en-US');
    const out = [];
    /* 1 Files: every file in the folder listing has a record, and every record sits in a known folder */
    const total = lib.listed != null ? lib.listed : (lib.scanTotal || recs.length);
    const folderSet = new Set(folders.map((f) => f.relPath));
    const lost = recs.filter((r) => r.folderRel && !folderSet.has(r.folderRel)).length;
    let st1 = 'ok', note1 = 'Verified: ' + n(recs.length) + ' records = ' + n(total) + ' files in the folder listing, in ' + n(folders.length) + ' folders.';
    if (!recs.length && scanning) { st1 = 'run'; note1 = 'Listing the folder…'; }
    else if (recs.length !== total) { st1 = scanning ? 'run' : 'bad'; note1 = n(recs.length) + ' records, but the folder listing had ' + n(total) + ' files.' + (scanning ? '' : ' Press Carry on to scan again.'); }
    else if (lost) { st1 = 'bad'; note1 = n(lost) + ' files point to a folder that is not recorded.'; }
    out.push({ id: 'files', n: 1, label: 'Files', what: 'every file and folder listed and saved', state: st1, done: recs.length, total, note: note1, action: st1 === 'bad' ? 'identify' : '' });
    /* 2 Explorer: checked by the page (the Explorer shows the database copy with the same count) */
    out.push({ id: 'explorer', n: 2, label: 'Explorer', what: 'the tree shown from the database', state: st1 === 'ok' ? 'check' : 'wait', done: 0, total: recs.length, note: st1 === 'ok' ? '' : 'Waits for Files.' });
    /* 3 Identify: every file opened once to tell what it really is */
    const deep = recs.filter((r) => r.deep !== false).length;
    const slow = recs.filter((r) => r.deep === false && /slow/i.test(r.textNote || '')).length;
    let st3 = 'wait', note3 = 'Waits for Files.';
    if (st1 === 'ok') {
      if (deep === recs.length) { st3 = 'ok'; note3 = 'Verified: all ' + n(recs.length) + ' files identified.'; }
      else if (scanning) { st3 = 'run'; note3 = n(recs.length - deep) + ' files still to open' + (slow ? ' (' + n(slow) + ' slow, left for later)' : '') + '.'; }
      else { st3 = 'bad'; note3 = n(recs.length - deep) + ' files not identified yet' + (slow ? ' (' + n(slow) + ' were slow: cloud drive?)' : '') + '. Press Carry on.'; }
    }
    out.push({ id: 'identify', n: 3, label: 'Identify', what: 'what each file really is', state: st3, done: deep, total: recs.length, note: note3, action: st3 === 'bad' ? 'identify' : '' });
    const gate = (id, label, what, data, okNote) => {
      let state = 'wait', note = 'Waits for Identify.', action = '';
      if (slRunning.has(scanKey(db, lib) + ':' + id)) { state = 'run'; note = 'Working…'; }
      else if (st3 === 'ok') {
        if (!data || !fresh(data.at)) { state = 'ready'; note = 'Ready to run.'; action = id; }
        else if (data.failed) { state = 'bad'; note = n(data.failed) + ' files could not be read for this check. ' + okNote(data); action = id; }
        else { state = 'ok'; note = 'Verified: ' + okNote(data); }
      }
      out.push({ id, n: out.length + 1, label, what, state, done: data && fresh(data.at) ? (data.checked || 0) : 0, total: data ? (data.candidates || 0) : 0, note, action });
    };
    const sl = lib.sl || {};
    /* 4 Duplicates: the same file twice (same size and same fingerprint), across the whole database */
    gate('dupes', 'Duplicates', 'the same file twice', sl.dupes, (d) => n(d.candidates) + ' same-size files fingerprinted: ' + n(d.groups) + (d.groups === 1 ? ' set' : ' sets') + ' of copies, ' + n(d.files) + (d.files === 1 ? ' file' : ' files') + ' in this source ' + (d.files === 1 ? 'has' : 'have') + ' a copy.');
    /* 5 Formats: the same book in several formats (EPUB + PDF + CBZ…) */
    gate('formats', 'Formats', 'the same book in several formats', sl.formats, (d) => n(d.books) + ' books from ' + n(d.files) + ' book files; ' + n(d.multi) + (d.multi === 1 ? ' book comes' : ' books come') + ' in more than one format.');
    /* 6–8 are not joined to the Save List yet: they say what is known, honestly */
    out.push({ id: 'artwork', n: 6, label: 'Artwork', what: 'covers, spines, backs', state: 'later', done: 0, total: 0, note: 'Covers are made in the Library as you browse; joining the Save List is next.' });
    out.push({ id: 'readable', n: 7, label: 'Readable', what: 'DRM, broken or cut-short books', state: 'later', done: 0, total: 0, note: 'Checked when covers are made in the Library; joining the Save List is next.' });
    const withText = recs.filter((r) => r.textChars > 0).length;
    out.push({ id: 'text', n: 8, label: 'Text, ISBN & Dewey', what: 'searchable text, book category', state: 'later', done: withText, total: recs.length, note: n(withText) + ' files have searchable text so far; reading books for ISBNs and Dewey numbers runs in the Library part.' });
    return out;
  }
  async function runDupes(db, lib) {
    const D = window.FileCraftDupes;
    if (!D) throw err(500, 'The fingerprint part is not loaded.');
    const bySize = new Map();
    const noise = /^(desktop\.ini|thumbs\.db|\.ds_store|icon\r?)$/i;   // system files: identical everywhere, never a real copy
    for (const f of db.files) { if (!(f.size > 0) || noise.test(f.name || '')) continue; if (!bySize.has(f.size)) bySize.set(f.size, []); bySize.get(f.size).push(f); }
    const cands = [];
    for (const g of bySize.values()) if (g.length > 1 && g.some((f) => f.libraryId === lib.id)) cands.push(...g);
    let checked = 0, failed = 0, lastSave = Date.now();
    for (const f of cands) {
      if (!f.qhash) {
        const owner = db.libraries.find((l) => l.id === f.libraryId);
        try {
          let timer;
          const blob = owner ? await Promise.race([openBlobDeep(db, owner, f.relPath, 0, f.name, f.mime, f.mtimeMs, true), new Promise((ok) => { timer = setTimeout(() => ok(null), 20000); })]) : null;
          clearTimeout(timer);
          const h = blob ? await Promise.race([D.quickHash(blob), new Promise((ok) => setTimeout(() => ok(''), 20000))]) : '';
          if (h) f.qhash = h; else failed++;
        } catch (e) { failed++; }
      }
      checked++;
      scanReport(db, lib, { phase: 'savelist', section: 'Duplicates', done: checked, total: cands.length, current: f.relPath });
      if (Date.now() - lastSave > 4000) { await putDb(db); lastSave = Date.now(); }
    }
    const groups = new Map();
    for (const f of cands) { if (!f.qhash) continue; const k = f.size + ':' + f.qhash; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
    let sets = 0;
    for (const f of db.files) if (f.dupGroup && cands.indexOf(f) < 0 && f.libraryId === lib.id) delete f.dupGroup;
    for (const [k, g] of groups) { if (g.length > 1) { sets++; g.forEach((f) => { f.dupGroup = k; }); } else delete g[0].dupGroup; }
    const files = db.files.filter((f) => f.libraryId === lib.id && f.dupGroup).length;
    lib.sl = Object.assign(lib.sl || {}, { dupes: { at: Date.now(), candidates: cands.length, checked, failed, groups: sets, files } });
    scanReport(db, lib, { phase: 'savelist-done', section: 'Duplicates' });
    scanState.delete(scanKey(db, lib));
  }
  function runFormats(db, lib) {
    const books = db.files.filter((f) => f.libraryId === lib.id && BOOK_EXT.has(String(f.ext || '').toLowerCase()));
    const byKey = new Map();
    for (const f of books) {
      const k = bookKeyOf(f.name) || f.name.toLowerCase();
      f.bookKey = k;
      if (!byKey.has(k)) byKey.set(k, new Set());
      byKey.get(k).add(String(f.ext).toLowerCase());
    }
    const multi = Array.from(byKey.values()).filter((x) => x.size > 1).length;
    lib.sl = Object.assign(lib.sl || {}, { formats: { at: Date.now(), candidates: books.length, checked: books.length, failed: 0, books: byKey.size, files: books.length, multi } });
  }
  async function runSaveList(db, lib, section) {
    if (section === 'identify') return rescanLibrary(db, lib);
    const key = scanKey(db, lib) + ':' + section;
    if (slRunning.has(key)) throw err(409, 'That check is already running.');
    slRunning.add(key);
    try {
      if (section === 'dupes') await runDupes(db, lib);
      else if (section === 'formats') runFormats(db, lib);
      else throw err(400, 'Unknown Save List section.');
      await putDb(db);
    } finally { slRunning.delete(key); }
  }

  async function rescanLibrary(db, lib) {
    let files = null, dirs = [], walkErrors = [];
    const handle = await handleForLib(db, lib);
    if (handle) {
      if (!(await ensurePerm(handle, 'read'))) throw err(409, 'Allow access to the folder again, then press Rescan.');
      const walked = { files: [], dirs: [], errors: [] };
      let shown = 0;
      scanReport(db, lib, { phase: 'reading', done: 0, total: 0 });
      await walkHandle(handle, '', walked, (n, d, rel, bad) => { if (Date.now() - shown > 250) { shown = Date.now(); scanReport(db, lib, { phase: 'reading', done: n, folders: d, current: rel, problems: bad }); } });
      files = walked.files; dirs = walked.dirs; walkErrors = walked.errors;
    } else {
      let mem = memoryFiles.get(db.slug + ':' + lib.id);
      if (!mem || !mem.length) {
        const saved = await persistedFiles(db, lib);
        if (saved.length) { mem = saved; memoryFiles.set(db.slug + ':' + lib.id, saved); }
      }
      if (!mem || !mem.length) throw err(409, lib.copies === 'none' ? 'This folder was too big to keep copies in browser storage. Use Link folder… on it so Rescan reads it from disk.' : 'This folder was added for one session only. Add the folder again to scan it.');
      files = mem.slice(); dirs = dirsFromFiles(files);
    }
    lib.status = 'scanning';
    activeScans.add(scanKey(db, lib));
    try {
      await putDb(db);
      try { await scanInto(db, lib, files, dirs, null, walkErrors); }
      catch (e) { lib.status = 'error'; lib.error = (e && e.message) || String(e); await putDb(db); scanReport(db, lib, { phase: 'error', text: lib.error }); throw e; }
      await autoSaveFolderFiles(db);
      await putDb(db);
      scanDone(db, lib);
    } finally { activeScans.delete(scanKey(db, lib)); }
    return libOut(db, lib);
  }

  /* ---------- clean names: rename files in a linked folder on disk ---------- */
  function safeNewName(oldRel, newRel) {
    const o = String(oldRel || ''), n = String(newRel || '');
    if (!o || !n || o === n) return; 
    const oi = o.lastIndexOf('/'), ni = n.lastIndexOf('/');
    if (o.slice(0, oi + 1) !== n.slice(0, ni + 1)) return null;
    const base = n.slice(ni + 1);
    if (!base || base === '.' || base === '..') return null;
    if (/[\\/:*?"<>|\u0000-\u001f]/.test(base)) return null;
    const Names = window.FileCraftNames;
    if (Names && typeof Names.cleanName === 'function' && Names.cleanName(base) !== base) return null;
    return base;
  }
  /* A safe name for an entry inside a ZIP archive (folders end with a slash). */
  function safeEntryName(oldName, newName) {
    const o = String(oldName == null ? '' : oldName), n = String(newName == null ? '' : newName);
    if (!n || n.length > 1024 || n.charAt(0) === '/') return null;
    if (/\\/.test(n) || /[<>:"|?*\u0000-\u001f]/.test(n)) return null;
    const parts = n.split('/');
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) { if (i !== parts.length - 1) return null; continue; }
      if (part === '.' || part === '..') return null;
    }
    if (/\/$/.test(o) && !/\/$/.test(n)) return null;
    return n;
  }
  async function cleanLibraryNames(db, lib, pairs) {
    if (lib.source === 'pull') throw err(400, 'Pulled sources follow the first database. Clean the names in the first database instead.');
    const handle = await handleForLib(db, lib);
    if (!handle) throw err(409, 'This source is not a linked folder now. Add the folder again to change its files.');
    if (!(await ensurePerm(handle, 'readwrite'))) throw err(403, 'Write access to the folder was not allowed. The browser asks for permission to change files in a folder.');
    const list = Array.isArray(pairs) ? pairs : [];
    if (!list.length) throw err(400, 'No file or folder names to change.');
    if (list.length > 5000) throw err(400, 'Too many names to rename at once.');
    const Zip = window.FileCraftZip;
    const Names = window.FileCraftNames;
    const byOld = new Map();
    for (const f of db.files) if (f.libraryId === lib.id) byOld.set(f.relPath, f);
    const folderByOld = new Map();
    for (const fo of db.folders) if (fo.libraryId === lib.id) folderByOld.set(fo.relPath, fo);
    const done = [], errors = [], used = new Set();
    let nameChanged = 0, foldersRenamed = 0, entriesRenamed = 0, zipCount = 0;
    let savedDone = 0, savedAt = Date.now();
    /* Every change is written to the Undo history as it happens. */
    const Undo = window.FileCraftUndo;
    const run = Undo ? await Undo.begin({ kind: 'clean', source: 'clean', label: 'Clean names in "' + lib.name + '"', dirName: handle.name || lib.name, dirHandle: handle, db: db.slug, libId: lib.id }) : null;
    const folderMap = new Map(); /* scan-time folder rel -> its new rel after this clean */
    const mapRel = (rel) => {
      const s = String(rel || '');
      if (!s) return s;
      const entries = Array.from(folderMap.entries()).sort((a, b) => b[0].length - a[0].length);
      for (const [o, n] of entries) {
        if (s === o) return n;
        if (s.indexOf(o + '/') === 0) return n + s.slice(o.length);
      }
      return s;
    };
    const safeBase = (name) => {
      const b = String(name || '');
      if (!b || b === '.' || b === '..') return '';
      if (/[\\/:*?"<>|\u0000-\u001f]/.test(b)) return '';
      if (Names && typeof Names.cleanName === 'function' && Names.cleanName(b) !== b) return '';
      return b;
    };
    const noteDone = async () => {
      if (!done.length || done.length === savedDone || done.length % 4 !== 0) return;
      savedDone = done.length; lib.updatedAt = Date.now();
      await putDb(db);
      if (Date.now() - savedAt > 1500) { savedAt = Date.now(); await writeDbFile(db, lib, handle); }
    };
    /* Folders first, parents before children: move each folder on disk, then move the stored paths with it. */
    const folderPairs = list.filter((p) => p && (p.kind === 'folder' || p.dir === true)).sort((a, b) => String(a.oldRel || '').split('/').length - String(b.oldRel || '').split('/').length);
    for (const p of folderPairs) {
      await noteDone();
      const oldRel0 = String(p.oldRel || '').replace(/^\/+|\/+$/g, '');
      const wantRel = String(p.newRel || '').replace(/^\/+|\/+$/g, '');
      if (!oldRel0 || !wantRel || oldRel0 === wantRel) continue;
      const curOld = mapRel(oldRel0);
      const slash = curOld.lastIndexOf('/');
      const parentPath = slash >= 0 ? curOld.slice(0, slash) : '';
      const ni = wantRel.lastIndexOf('/');
      const newParent = ni >= 0 ? wantRel.slice(0, ni) : '';
      const newBase = wantRel.slice(ni + 1);
      if (parentPath !== newParent) { errors.push(oldRel0 + ': a folder can only be renamed inside its own folder.'); continue; }
      if (!safeBase(newBase)) { errors.push(oldRel0 + ': not a safe new folder name.'); continue; }
      if (used.has(wantRel.toLowerCase())) { errors.push(oldRel0 + ': two folders would get the same new name.'); continue; }
      const frec = folderByOld.get(oldRel0);
      if (!frec) { errors.push(oldRel0 + ': not in this source now. Press Rescan.'); continue; }
      const oldBase = curOld.slice(slash + 1);
      try {
        let parent = handle;
        if (parentPath) for (const part of parentPath.split('/')) parent = await parent.getDirectoryHandle(part);
        let exists = false;
        try { await parent.getDirectoryHandle(newBase); exists = true; } catch (e) { exists = false; }
        if (!exists) { try { await parent.getFileHandle(newBase); exists = true; } catch (e) { /* no file with that name */ } }
        if (exists && newBase !== oldBase) { errors.push(oldRel0 + ': a folder or file named "' + newBase + '" already exists there.'); continue; }
        const dh = await parent.getDirectoryHandle(oldBase);
        let moved = false;
        if (typeof dh.move === 'function') { try { await dh.move(newBase); moved = true; } catch (e) { moved = false; } }
        if (!moved) {
          /* Browsers without a folder move (or a refused move): copy the tree to the new name, then remove the old folder. */
          const nd = await parent.getDirectoryHandle(newBase, { create: true });
          const copyTree = async (src, dst) => {
            for await (const [n, h] of src.entries()) {
              if (h.kind === 'directory') { await copyTree(h, await dst.getDirectoryHandle(n, { create: true })); }
              else {
                const f = await h.getFile();
                const nh = await dst.getFileHandle(n, { create: true });
                const w = await nh.createWritable();
                await f.stream().pipeTo(w);
              }
            }
          };
          try { await copyTree(dh, nd); }
          catch (e) { try { await parent.removeEntry(newBase, { recursive: true }); } catch (e2) { /* nothing to remove */ } throw e; }
          await parent.removeEntry(oldBase, { recursive: true });
        }
        folderMap.set(oldRel0, wantRel);
        frec.relPath = wantRel; frec.parentRel = newParent; frec.name = newBase;
        used.add(wantRel.toLowerCase());
        foldersRenamed++;
        done.push({ oldRel: oldRel0, newRel: wantRel, kind: 'folder', id: frec.id });
        if (run) await run.add({ t: 'folder', oldRel: curOld, newRel: wantRel });
      } catch (e) {
        errors.push(oldRel0 + ': ' + (e && e.message ? e.message : String(e)));
      }
    }
    if (folderMap.size) {
      for (const f of db.files) {
        if (f.libraryId !== lib.id) continue;
        const np = mapRel(f.relPath);
        if (np === f.relPath) continue;
        f.relPath = np; f.folderRel = mapRel(f.folderRel || ''); f.name = np.slice(np.lastIndexOf('/') + 1);
      }
      for (const fo of db.folders) {
        if (fo.libraryId !== lib.id) continue;
        const np = mapRel(fo.relPath);
        if (np === fo.relPath) continue;
        fo.relPath = np; fo.parentRel = mapRel(fo.parentRel || ''); fo.name = np.slice(np.lastIndexOf('/') + 1);
      }
    }
    for (const p of list) {
      if (!p || p.kind === 'folder' || p.dir === true) continue;
      /* Keep completed renames when the page refreshes in the middle of a long clean. */
      await noteDone();
      const oldRel0 = String(p.oldRel || ''), wantRel = String(p.newRel || '');
      const curOld = mapRel(oldRel0);
      const wantBase = wantRel.slice(wantRel.lastIndexOf('/') + 1);
      const wantZip = Array.isArray(p.entries) && p.entries.length > 0;
      if (!wantBase) continue;
      let newBase = '';
      if (wantBase === curOld.slice(curOld.lastIndexOf('/') + 1) && wantZip) {
        newBase = safeBase(wantBase);
        if (!newBase) { errors.push(oldRel0 + ': not a safe new name.'); continue; }
      } else {
        newBase = safeBase(wantBase);
        if (!newBase) { errors.push(oldRel0 + ': not a safe new name.'); continue; }
        if (newBase === curOld.slice(curOld.lastIndexOf('/') + 1) && !wantZip) continue;
      }
      const folder = curOld.lastIndexOf('/') >= 0 ? curOld.slice(0, curOld.lastIndexOf('/')) : '';
      const newRel = (folder ? folder + '/' : '') + newBase;
      if (used.has(newRel.toLowerCase())) { errors.push(oldRel0 + ': two files would get the same new name.'); continue; }
      const rec = byOld.get(oldRel0);
      if (!rec) { errors.push(oldRel0 + ': not in this source now. Press Rescan.'); continue; }
      const oldRel = curOld;
      /* Entry renames inside a ZIP archive: check every new entry name first. */
      let entryMap = null;
      if (wantZip) {
        entryMap = new Map();
        const seen = new Set();
        let bad = '';
        for (const en of p.entries) {
          const o = String(en && en.oldName || ''), n = safeEntryName(o, en && en.newName);
          if (o === '' || n === null) { bad = o || '?'; break; }
          if (seen.has(n)) { bad = n; break; }
          seen.add(n);
          entryMap.set(o, n);
        }
        if (bad) { errors.push(oldRel + ': not a safe name inside the archive (' + bad + ').'); continue; }
      }
      try {
        const oi = oldRel.lastIndexOf('/');
        const folder = oi >= 0 ? oldRel.slice(0, oi) : '';
        const oldBase = oldRel.slice(oi + 1);
        let dir = handle;
        if (folder) for (const part of folder.split('/')) dir = await dir.getDirectoryHandle(part);
        if (newBase !== oldBase) {
          let exists = true;
          try { await dir.getFileHandle(newBase); } catch (e) { exists = false; }
          if (exists) { errors.push(oldRel + ': a file named "' + newBase + '" already exists there.'); continue; }
        }
        const fh = await dir.getFileHandle(oldBase);
        if (!wantZip) {
          /* Plain rename: move or copy the File as a whole and never read it into memory,
             so files larger than 4 GB rename fine. */
          if (newBase === oldBase) continue;
          let moved = false;
          if (typeof fh.move === 'function') {
            try { await fh.move(newBase); moved = true; } catch (e) { moved = false; }
          }
          if (!moved) {
            const oldFile = await fh.getFile();
            const out = await dir.getFileHandle(newBase, { create: true });
            const w = await out.createWritable();
            try { await w.write(oldFile); await w.close(); }
            catch (e) { try { await out.remove(); } catch (e2) { /* ignore */ } throw e; }
            await dir.removeEntry(oldBase);
          }
          rec.relPath = newRel; rec.name = newBase;
          rec.ext = newBase.indexOf('.') > 0 ? newBase.slice(newBase.lastIndexOf('.') + 1).toLowerCase() : '';
          rec.mtimeMs = Date.now();
          used.add(newRel.toLowerCase());
          nameChanged++;
          done.push({ oldRel: oldRel0, newRel: newRel, id: rec.id });
          if (run) await run.add({ t: 'file', oldRel: oldRel, newRel: newRel });
          continue;
        }
        const oldBytes = new Uint8Array(await (await fh.getFile()).arrayBuffer());
        if (wantZip) {
          /* Rewrite the archive with the new entry names, then write it under its new name. */
          if (!Zip || typeof Zip.read !== 'function' || typeof Zip.make !== 'function') throw new Error('the ZIP tools are not loaded. Reload the page and try again.');
          const z = Zip.read(oldBytes);
          if ((z.entries || []).some((e) => e.encrypted)) throw new Error('it has password-protected entries.');
          if (!z.entries.length) throw new Error('the archive has no entries.');
          const inner = [];
          let sum = 0;
          const limit = Math.min(Zip.MAX_TOTAL || 512 * 1024 * 1024, 512 * 1024 * 1024);
          const entryLimit = Math.min(Zip.MAX_ENTRY || 200 * 1024 * 1024, 200 * 1024 * 1024);
          for (const e of z.entries) {
            const nm = entryMap.has(e.name) ? entryMap.get(e.name) : e.name;
            if (e.dir) { inner.push({ name: /\/$/.test(nm) ? nm : nm + '/', data: new Uint8Array(0) }); continue; }
            const data = await Zip.extract(oldBytes, e, entryLimit);
            sum += data.length;
            if (sum > limit) throw new Error('the unpacked files are larger than the ' + Math.round(limit / 1048576) + ' MB limit.');
            inner.push({ name: nm, data: data });
          }
          const rebuilt = await Zip.make(inner, { deflate: true });
          const out = await dir.getFileHandle(newBase, { create: true });
          const w = await out.createWritable();
          try { await w.write(rebuilt); await w.close(); }
          catch (e) { if (newBase !== oldBase) { try { await out.remove(); } catch (e2) { /* ignore */ } } throw e; }
          if (newBase !== oldBase) await dir.removeEntry(oldBase);
          rec.relPath = newRel; rec.name = newBase;
          rec.size = rebuilt.length; rec.mtimeMs = Date.now(); rec.sha256 = null;
          rec.text = ''; rec.textChars = 0; rec.textSource = 'none'; rec.textState = 'none'; rec.textNote = '';
          used.add(newRel.toLowerCase());
          let n = 0;
          for (const e of z.entries) if (entryMap.has(e.name)) n++;
          entriesRenamed += n; zipCount++;
          if (newBase !== oldBase) nameChanged++;
          done.push({ oldRel: oldRel0, newRel: newRel, id: rec.id, entries: n });
          if (run) await run.add({ t: 'file', oldRel: oldRel, newRel: newRel, afterSize: rebuilt.length, zip: Array.from(entryMap).filter((x) => x[0] !== x[1]).map((x) => ({ oldName: x[0], newName: x[1] })), backup: oldBytes.length <= zipBackupMax() ? oldBytes : null });
          continue;
        }
        throw new Error('nothing to rename.');
      } catch (e) {
        errors.push(oldRel + ': ' + (e && e.message ? e.message : String(e)));
      }
    }
    const kept = run ? await run.end() : null;
    if (done.length) {
      lib.updatedAt = Date.now();
      await autoSaveFolderFiles(db);
      await putDb(db);
    }
    return { ok: true, renamed: done.length, foldersRenamed, nameChanged, entriesRenamed, zipCount, changed: done, errors, undoId: kept ? kept.id : '', undoSaved: kept ? kept.saved : false, library: libOut(db, lib) };
  }
  function zipBackupMax() { return (window.FileCraftUndo && window.FileCraftUndo.ZIP_BACKUP_MAX) || 0; }
  /* After an undo, move the stored paths back so the source keeps what it knows about each file. */
  async function restoreNames(dbSlug, libId, steps) {
    const { db } = await resolveDb(dbSlug);
    const lib = db.libraries.find((l) => l.id === Number(libId));
    if (!lib) return false;
    const base = (p) => p.slice(p.lastIndexOf('/') + 1);
    for (const s of steps) {
      const from = s.oldName, to = s.newName;
      const swap = (rel) => rel === from ? to : (s.kind === 'folder' && String(rel).indexOf(from + '/') === 0 ? to + rel.slice(from.length) : rel);
      for (const f of db.files) {
        if (f.libraryId !== lib.id) continue;
        const np = swap(f.relPath);
        f.folderRel = swap(f.folderRel || '');
        if (np === f.relPath) continue;
        f.relPath = np; f.name = base(np);
        f.ext = f.name.indexOf('.') > 0 ? f.name.slice(f.name.lastIndexOf('.') + 1).toLowerCase() : '';
        if (s.kind !== 'folder') f.mtimeMs = Date.now();
      }
      if (s.kind !== 'folder') continue;
      for (const fo of db.folders) {
        if (fo.libraryId !== lib.id) continue;
        fo.parentRel = swap(fo.parentRel || '');
        const np = swap(fo.relPath);
        if (np !== fo.relPath) { fo.relPath = np; fo.name = base(np); }
      }
    }
    lib.updatedAt = Date.now();
    await autoSaveFolderFiles(db);
    await putDb(db);
    return true;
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
    let saved = null;
    try { saved = await getBytesRec(bytesKey(db.slug, lib.id, relPath)); } catch (e) { saved = null; }
    if (saved != null) return saved instanceof Uint8Array ? saved : new Uint8Array(saved);
    throw err(404, 'This folder is not connected now. Add the folder again to open its files.');
  }
  async function readBytesDeep(db, lib, relPath, depth) {
    const link = db.pulls && db.pulls[lib.id];
    if (lib.source === 'pull' && link && depth < 8) {
      const odb = await getDb(link.originDb);
      if (!odb) throw err(404, 'The database "' + (link.originDbName || '') + '" is not in this browser now. Add its folder again.');
      const olib = odb.libraries.find((l) => l.slug === link.originLibrarySlug);
      if (!olib) throw err(404, 'The source "' + (link.originLibraryName || '') + '" is not in "' + (link.originDbName || '') + '" now. Add its folder again.');
      return readBytesDeep(odb, olib, relPath, depth + 1);
    }
    return readBytesFrom(db, lib, relPath);
  }
  async function readFile(id, dbSlug) {
    const { db } = await resolveDb(dbSlug);
    const f = db.files.find((x) => x.id === Number(id));
    if (!f) throw err(404, 'File not found in the catalog.');
    const lib = db.libraries.find((l) => l.id === f.libraryId);
    if (!lib) throw err(404, 'Source not found.');
    return readBytesDeep(db, lib, f.relPath, 0);
  }
  /* Open a file without reading all of it: a linked folder gives a disk-backed File
     that the browser streams. Used for files over 256 MB. */
  async function openBlobDeep(db, lib, relPath, depth, name, type, mtime, quiet) {
    const link = db.pulls && db.pulls[lib.id];
    if (lib.source === 'pull' && link && depth < 8) {
      const odb = await getDb(link.originDb);
      if (!odb) throw err(404, 'The database "' + (link.originDbName || '') + '" is not in this browser now. Add its folder again.');
      const olib = odb.libraries.find((l) => l.slug === link.originLibrarySlug);
      if (!olib) throw err(404, 'The source "' + (link.originLibraryName || '') + '" is not in "' + (link.originDbName || '') + '" now. Add its folder again.');
      return openBlobDeep(odb, olib, relPath, depth + 1, name, type, mtime, quiet);
    }
    const handle = await handleForLib(db, lib);
    if (handle) {
      const allowed = quiet && handle.queryPermission ? (await handle.queryPermission({ mode: 'read' })) === 'granted' : await ensurePerm(handle, 'read');
      if (!allowed) throw err(409, 'Allow access to the folder again, then open the file.');
      const parts = String(relPath).split('/');
      try {
        let dir = handle;
        for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i]);
        const fh = await dir.getFileHandle(parts[parts.length - 1]);
        return await fh.getFile();
      } catch (e) { throw err(404, 'The file is no longer in that folder. Press Rescan.'); }
    }
    const mem = memoryFiles.get(db.slug + ':' + lib.id);
    if (mem) {
      const hit = mem.find((x) => x.rel === relPath);
      if (hit) return hit.file;
    }
    let saved = null;
    try { saved = await getBytesRec(bytesKey(db.slug, lib.id, relPath)); } catch (e) { saved = null; }
    if (saved != null) return new File([saved instanceof Uint8Array ? saved : new Uint8Array(saved)], name || 'file', { type: type || '', lastModified: mtime || Date.now() });
    throw err(404, 'This file opens from its folder, and “' + lib.name + '” is not connected to its folder in this browser. Press 🔗 Reconnect in the status line (or Reconnect folder… in the File library) and pick the folder once: nothing is copied or written.');
  }
  async function openBlob(id, dbSlug) {
    const { db } = await resolveDb(dbSlug);
    const f = db.files.find((x) => x.id === Number(id));
    if (!f) throw err(404, 'File not found in the catalog.');
    const lib = db.libraries.find((l) => l.id === f.libraryId);
    if (!lib) throw err(404, 'Source not found.');
    return openBlobDeep(db, lib, f.relPath, 0, f.name, f.mime, f.mtimeMs);
  }

  /* Every file of one database, for Library mode: the list, and a reader that loads the
     database only once. `ask` false never shows a permission prompt. */
  async function libraryFiles(dbSlug) {
    const { db } = await resolveDb(dbSlug);
    const libs = new Map(db.libraries.map((l) => [l.id, l]));
    const byId = new Map(db.files.map((f) => [f.id, f]));
    return {
      files: db.files.filter((f) => libs.has(f.libraryId)).map((f) => ({ id: f.id, path: libs.get(f.libraryId).name + '/' + f.relPath, name: f.name, size: f.size || 0, mtime: f.mtimeMs || 0, sha256: f.sha256 || '' })),
      open: async (id, ask) => {
        const f = byId.get(id);
        if (!f) throw err(404, 'File not found in the catalog.');
        return openBlobDeep(db, libs.get(f.libraryId), f.relPath, 0, f.name, f.mime, f.mtimeMs, !ask);
      },
    };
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
    if (out.status === 'scanning' && !activeScans.has(scanKey(db, lib)) && lib.deepLeft != null && lib.fileCount) {
      /* The file scan was saved; only the deep scan stopped: the tree is complete. */
      out.status = 'ready';
      out.error = '';
      out.note = 'File scan saved: all ' + Number(lib.fileCount).toLocaleString('en-US') + ' files and ' + Number(lib.folderCount || 0).toLocaleString('en-US') + ' folders. Deep scan stopped with ' + Number(lib.deepLeft).toLocaleString('en-US') + ' files not opened yet: press Rescan to carry on.';
    } else if (out.status === 'scanning' && !activeScans.has(scanKey(db, lib))) {
      out.status = 'error';
      out.error = lib.scanTotal ? 'The scan stopped at ' + Number(lib.scanDone || 0).toLocaleString('en-US') + ' of ' + Number(lib.scanTotal).toLocaleString('en-US') + ' files (page closed or reloaded). Press Rescan to carry on: files already read are kept.' : 'The scan did not finish. Press Rescan to scan the folder again.';
    }
    return out;
  }
  function fileOut(db, f) {
    const lib = db.libraries.find((l) => l.id === f.libraryId);
    return {
      id: f.id, libraryId: f.libraryId, folderId: f.folderId, name: f.name, relPath: f.relPath, ext: f.ext, kind: f.kind, mime: f.mime,
      size: f.size, mtimeMs: f.mtimeMs, sha256: f.sha256 || null, textSource: f.textSource || 'none', textState: f.textState || 'none',
      textChars: f.textChars || (f.text || '').length, ocr: false, note: f.textNote || f.note || '', libraryName: lib ? lib.name : '',
      rootPath: lib ? (lib.rootPath || '') : '',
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
  function browse(db, lib, relInput, limit, offset, sort) {
    const rel = String(relInput || '').replace(/^\/+|\/+$/g, '');
    if (rel && !db.folders.some((f) => f.libraryId === lib.id && f.relPath === rel)) return null;
    const sortKey = String(sort || 'name');
    const crumbs = [{ name: lib.name, path: '' }];
    if (rel) { let acc = ''; for (const part of rel.split('/')) { acc = acc ? acc + '/' + part : part; crumbs.push({ name: part, path: acc }); } }
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || String(a.relPath || '').localeCompare(String(b.relPath || ''));
    const folders = db.folders.filter((f) => f.libraryId === lib.id && f.parentRel === rel && f.relPath !== '')
      .sort((a, b) => (sortKey === 'name-desc' ? -byName(a, b) : byName(a, b)))
      .map((f) => Object.assign({ id: f.id, name: f.name, relPath: f.relPath }, foldStats(db, lib.id, f.relPath)));
    const all = db.files.filter((f) => f.libraryId === lib.id && (f.folderRel || '') === rel);
    if (sortKey === 'name-desc') all.sort((a, b) => -byName(a, b));
    else if (sortKey === 'size') all.sort((a, b) => (b.size || 0) - (a.size || 0) || byName(a, b));
    else if (sortKey === 'size-asc') all.sort((a, b) => (a.size || 0) - (b.size || 0) || byName(a, b));
    else if (sortKey === 'newest') all.sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0) || byName(a, b));
    else if (sortKey === 'oldest') all.sort((a, b) => (a.mtimeMs || 0) - (b.mtimeMs || 0) || byName(a, b));
    else if (sortKey === 'type') all.sort((a, b) => String(a.ext || '').localeCompare(String(b.ext || ''), undefined, { sensitivity: 'base' }) || byName(a, b));
    else all.sort(byName);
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
    const ext = String(p.ext || '').toLowerCase().replace(/^\./, '');
    const tokens = (q.match(/[\p{L}\p{N}_]+/gu) || []).filter((t) => t.length <= 80).slice(0, 12).map((t) => t.toLowerCase());
    let rows = db.files.filter((f) => (!libraryId || f.libraryId === libraryId) && (!kind || f.kind === kind) && (!ext || String(f.ext || '').toLowerCase() === ext));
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
    const saved = await autoSaveFolderFiles(db);
    await putDb(db);
    return { ok: true, browser: true, folderFiles: saved.files, folderErrors: saved.errors, libraries: db.libraries.length };
  }
  async function clearData(dbSlug) {
    const { db } = await resolveDb(dbSlug);
    const libs = (db.libraries || []).slice();
    /* Clear the browser record first. A folder handle or a browser permission prompt must never keep the data. */
    db.libraries = []; db.files = []; db.folders = []; db.pulls = {};
    for (const key of Array.from(memoryFiles.keys())) if (key.indexOf(db.slug + ':') === 0) memoryFiles.delete(key);
    await deleteBytesPrefix(db.slug + ':');
    await putDb(db);
    /* Best effort: mark the database file in a linked folder as cleared. Only write when access is already granted,
       so no permission prompt opens during Empty temp, and never wait longer than 1.5 s for a folder. */
    const mark = (async () => {
      for (const lib of libs) {
        if (!lib.dbFile) continue;
        let h = null;
        try { h = await handleForLib(db, lib); } catch (e) { h = null; }
        if (!h) continue;
        try {
          if (typeof h.queryPermission === 'function') {
            let s = 'prompt';
            try { s = await h.queryPermission({ mode: 'readwrite' }); } catch (e) { s = 'prompt'; }
            if (s !== 'granted') continue;
          }
          const fh = await h.getFileHandle(lib.dbFile, { create: true });
          const w = await fh.createWritable();
          await w.write(JSON.stringify({ app: 'filecraft', format: 'filecraft-browser-db', version: 1, savedAt: new Date().toISOString(), browserTag: TAG, database: { slug: db.slug, name: db.name }, cleared: true }));
          await w.close();
        } catch (e) { /* keep browser clear */ }
      }
    })();
    await Promise.race([mark, new Promise((res) => setTimeout(res, 1500))]);
    return { ok: true, cleared: true };
  }
  async function setDefault(slug) {
    const db = await getDb(String(slug || ''));
    if (!db) throw err(404, 'Database not found.');
    lsSet(DEFAULT_KEY, db.slug);
    const { dbs, def } = await ensureDefaultDb();
    return { ok: true, default: db.slug, databases: listDatabaseOut(dbs, def) };
  }

  /* ---------- TreeSize-style analysis and snapshots ---------- */
  function normRel(s) { return String(s == null ? '' : s).replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''); }
  function dirOfRel(rel) { const r = normRel(rel); const i = r.lastIndexOf('/'); return i >= 0 ? r.slice(0, i) : ''; }
  function excludeRegexes(raw) {
    return String(raw || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean).map((p) => {
      const g = p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]');
      try { return new RegExp('(^|/)' + g + '(/|$)', 'i'); } catch (e) { return null; }
    }).filter(Boolean);
  }
  function normalizeAnalysisOpts(raw) {
    const o = raw || {};
    const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
    return {
      libraryId: o.libraryId ? Number(o.libraryId) : null,
      path: normRel(o.path), minSize: num(o.minSize), maxSize: num(o.maxSize), olderDays: num(o.olderDays),
      ext: String(o.ext || '').trim(), exclude: String(o.exclude || '').trim(),
    };
  }
  function analysisMatches(f, opt, now, excludes) {
    const rel = normRel(f.relPath);
    if (opt.path && !(rel === opt.path || rel.startsWith(opt.path + '/'))) return false;
    if (opt.minSize != null && f.size < opt.minSize) return false;
    if (opt.maxSize != null && f.size > opt.maxSize) return false;
    if (opt.olderDays != null && opt.olderDays > 0) {
      if (!(f.mtimeMs > 0) || f.mtimeMs > now - opt.olderDays * 86400000) return false;
    }
    if (opt.ext) {
      const want = opt.ext.split(/[,\s]+/).map((x) => x.replace(/^\./, '').toLowerCase()).filter(Boolean);
      if (want.length && want.indexOf('*') < 0) {
        const e = String(f.ext || '').toLowerCase();
        if (e === '') { if (want.indexOf('none') < 0 && want.indexOf('(none)') < 0) return false; }
        else if (want.indexOf(e) < 0) return false;
      }
    }
    if (excludes.length && excludes.some((re) => re.test(rel))) return false;
    return true;
  }
  function analysisFromRows(rows, filters, now) {
    const scopePath = normRel(filters.path);
    const folderMap = new Map();
    const addFolder = (rel, size) => {
      let cur = rel;
      while (cur && cur !== scopePath) {
        if (!folderMap.has(cur)) folderMap.set(cur, { relPath: cur, name: cur.slice(cur.lastIndexOf('/') + 1), parentRel: dirOfRel(cur), size: 0, files: 0 });
        const fo = folderMap.get(cur); fo.size += size; fo.files += 1;
        const i = cur.lastIndexOf('/'); cur = i >= 0 ? cur.slice(0, i) : '';
        if (scopePath && !(cur === scopePath || cur.startsWith(scopePath + '/'))) break;
      }
    };
    const withFolder = rows.map((r) => {
      const relPath = normRel(r.relPath);
      const folderRel = r.folderRel != null ? normRel(r.folderRel) : dirOfRel(relPath);
      if (folderRel) addFolder(folderRel, r.size || 0);
      return Object.assign({}, r, { relPath, folderRel });
    });
    const childrenByParent = new Map();
    for (const fo of folderMap.values()) {
      if (fo.relPath === scopePath) continue;
      if (scopePath && !fo.relPath.startsWith(scopePath + '/')) continue;
      if (!childrenByParent.has(fo.parentRel)) childrenByParent.set(fo.parentRel, []);
      childrenByParent.get(fo.parentRel).push(fo);
    }
    for (const arr of childrenByParent.values()) arr.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
    const folders = [];
    const walkFolders = (parent, depth) => {
      for (const fo of childrenByParent.get(parent) || []) {
        folders.push({ relPath: fo.relPath, parentRel: fo.parentRel, name: fo.name, depth, size: fo.size, files: fo.files });
        walkFolders(fo.relPath, depth + 1);
      }
    };
    walkFolders(scopePath, 1);
    const totalBytes = withFolder.reduce((s, r) => s + (r.size || 0), 0);
    const totalFiles = withFolder.length;
    const typesMap = new Map();
    for (const r of withFolder) {
      const e = String(r.ext || '').toLowerCase();
      const key = e || 'none';
      if (!typesMap.has(key)) typesMap.set(key, { key, label: e ? '.' + e.toUpperCase() : 'No extension', files: 0, bytes: 0 });
      const t = typesMap.get(key); t.files++; t.bytes += r.size || 0;
    }
    const types = Array.from(typesMap.values()).sort((a, b) => b.bytes - a.bytes || b.files - a.files).slice(0, 40);
    types.forEach((t) => { t.share = totalBytes ? t.bytes / totalBytes : 0; });
    const ageDefs = [
      ['today', 'Today', 0, 1], ['week', '1–7 days', 1, 7], ['month', '8–30 days', 7, 30],
      ['year', '31–365 days', 30, 365], ['three', '1–3 years', 365, 1095], ['older', 'Over 3 years', 1095, Infinity],
      ['unknown', 'Unknown date', null, null],
    ];
    const ages = ageDefs.map(([key, label]) => ({ key, label, files: 0, bytes: 0 }));
    const ageByKey = new Map(ages.map((a) => [a.key, a]));
    for (const r of withFolder) {
      let key = 'unknown';
      if (r.mtimeMs > 0) {
        const days = (now - r.mtimeMs) / 86400000;
        if (days < 1) key = 'today'; else if (days <= 7) key = 'week'; else if (days <= 30) key = 'month'; else if (days <= 365) key = 'year'; else if (days <= 1095) key = 'three'; else key = 'older';
      }
      const a = ageByKey.get(key); a.files++; a.bytes += r.size || 0;
    }
    ages.forEach((a) => { a.share = totalBytes ? a.bytes / totalBytes : 0; });
    const largest = withFolder.slice().sort((a, b) => (b.size || 0) - (a.size || 0) || a.name.localeCompare(b.name)).slice(0, 20);
    const oldest = withFolder.filter((r) => r.mtimeMs > 0).sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name)).slice(0, 20);
    const directFolders = (childrenByParent.get(scopePath) || []).map((fo) => ({ type: 'folder', name: fo.name, path: fo.relPath, size: fo.size, files: fo.files }));
    const directFiles = withFolder.filter((r) => r.folderRel === scopePath).map((r) => ({ type: 'file', id: r.id, name: r.name, path: r.relPath, size: r.size || 0, kind: r.kind || 'other', ext: r.ext || '' }));
    directFiles.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
    let items = directFolders.concat(directFiles);
    items.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
    if (items.length > 24) {
      const kept = items.slice(0, 23), rest = items.slice(23);
      kept.push({ type: 'other', name: rest.length + ' more items', path: '', size: rest.reduce((s, x) => s + (x.size || 0), 0), count: rest.length });
      items = kept;
    }
    return {
      totals: { files: totalFiles, bytes: totalBytes, folders: folders.length, zeroByte: withFolder.filter((r) => !(r.size > 0)).length },
      folders, types, ages, largest, oldest,
      treemap: { path: scopePath, items },
    };
  }
  function analysis(db, rawOpts) {
    const opt = normalizeAnalysisOpts(rawOpts);
    let lib = null;
    if (opt.libraryId) {
      lib = db.libraries.find((l) => l.id === opt.libraryId);
      if (!lib) throw err(404, 'Source not found.');
    }
    const now = Date.now();
    const excludes = excludeRegexes(opt.exclude);
    const rows = [];
    for (const f of db.files) {
      if (opt.libraryId && f.libraryId !== opt.libraryId) continue;
      const row = Object.assign({}, fileOut(db, f), { folderRel: f.folderRel != null ? normRel(f.folderRel) : dirOfRel(f.relPath), relPath: normRel(f.relPath) });
      if (analysisMatches(row, opt, now, excludes)) rows.push(row);
    }
    const out = analysisFromRows(rows, opt, now);
    out.scope = { libraryId: opt.libraryId, libraryName: lib ? lib.name : 'All sources', path: opt.path, all: !opt.libraryId };
    out.filters = { minSize: opt.minSize, maxSize: opt.maxSize, olderDays: opt.olderDays, ext: opt.ext, exclude: opt.exclude };
    return out;
  }
  function snapshotEntries(db, libraryId) {
    let lib = null;
    if (libraryId) {
      lib = db.libraries.find((l) => l.id === Number(libraryId));
      if (!lib) throw err(404, 'Source not found.');
    }
    const entries = [];
    for (const f of db.files) {
      if (libraryId && f.libraryId !== Number(libraryId)) continue;
      const l = db.libraries.find((x) => x.id === f.libraryId);
      entries.push({ library: l ? l.name : '', relPath: normRel(f.relPath), size: f.size || 0, mtimeMs: f.mtimeMs || 0, kind: f.kind || 'other' });
    }
    return { scope: { libraryId: libraryId ? Number(libraryId) : null, libraryName: lib ? lib.name : 'All sources', all: !libraryId }, entries };
  }
  function snapshotSummary(s) { return { id: s.id, name: s.name, createdAt: s.createdAt, scope: s.scope, files: s.entries.length, bytes: s.entries.reduce((sum, x) => sum + (x.size || 0), 0) }; }
  function createSnapshot(db, name, libraryId) {
    const { scope, entries } = snapshotEntries(db, libraryId);
    const clean = String(name == null ? '' : name).trim().slice(0, 80) || ('Snapshot ' + new Date().toLocaleString());
    const rec = { id: nextId(db), name: clean, createdAt: Date.now(), scope: scope.libraryName, scopeInfo: scope, entries };
    db.snapshots = Array.isArray(db.snapshots) ? db.snapshots : [];
    db.snapshots.push(rec);
    return rec;
  }
  function compareSnapshotEntries(fromName, fromEntries, toName, toEntries) {
    const mapOf = (list) => { const m = new Map(); for (const e of list || []) m.set((e.library || '') + '\u0000' + normRel(e.relPath), e); return m; };
    const a = mapOf(fromEntries), b = mapOf(toEntries);
    const added = [], removed = [], grown = [], shrunk = [];
    for (const [k, e] of b) if (!a.has(k)) added.push({ library: e.library || '', relPath: normRel(e.relPath), size: e.size || 0 });
    for (const [k, e] of a) {
      if (!b.has(k)) { removed.push({ library: e.library || '', relPath: normRel(e.relPath), size: e.size || 0 }); continue; }
      const n = b.get(k), delta = (n.size || 0) - (e.size || 0);
      if (delta > 0) grown.push({ library: n.library || '', relPath: normRel(n.relPath), from: e.size || 0, to: n.size || 0, delta });
      else if (delta < 0) shrunk.push({ library: n.library || '', relPath: normRel(n.relPath), from: e.size || 0, to: n.size || 0, delta });
    }
    const byAbs = (x, y) => Math.abs(y.delta || y.size || 0) - Math.abs(x.delta || x.size || 0);
    added.sort(byAbs); removed.sort(byAbs); grown.sort(byAbs); shrunk.sort(byAbs);
    const fromBytes = (fromEntries || []).reduce((s, x) => s + (x.size || 0), 0), toBytes = (toEntries || []).reduce((s, x) => s + (x.size || 0), 0);
    return {
      from: { name: fromName }, to: { name: toName },
      summary: { fromFiles: (fromEntries || []).length, toFiles: (toEntries || []).length, fromBytes, toBytes, bytesDelta: toBytes - fromBytes, addedCount: added.length, removedCount: removed.length, grownCount: grown.length, shrunkCount: shrunk.length, changedCount: added.length + removed.length + grown.length + shrunk.length },
      added: added.slice(0, 50), removed: removed.slice(0, 50), grown: grown.slice(0, 50), shrunk: shrunk.slice(0, 50),
    };
  }
  function compareSnapshots(db, fromRef, toRef, libraryId) {
    const load = (ref) => {
      if (String(ref) === 'current') return { name: 'Current', entries: snapshotEntries(db, libraryId || null).entries };
      const snap = (db.snapshots || []).find((s) => s.id === Number(ref));
      if (!snap) throw err(404, 'Snapshot not found.');
      return { name: snap.name, entries: snap.entries || [] };
    };
    const from = load(fromRef), to = load(toRef);
    const out = compareSnapshotEntries(from.name, from.entries, to.name, to.entries);
    out.from.id = String(fromRef) === 'current' ? 'current' : Number(fromRef);
    out.to.id = String(toRef) === 'current' ? 'current' : Number(toRef);
    return out;
  }

  /* ---------- database file manager (export, import, folder files) ---------- */
  async function exportDatabase(dbSlug) {
    const { db } = await resolveDb(dbSlug);
    const payload = {
      app: 'filecraft', format: 'filecraft-browser-master', version: 1, savedAt: new Date().toISOString(), browserTag: TAG,
      database: { slug: db.slug, name: db.name },
      libraries: db.libraries.map((l) => Object.assign({}, l, { handleKey: '', dbFile: '', dbError: '' })),
      folders: db.folders, files: db.files, pulls: db.pulls || {},
    };
    return { filename: 'FileCraft-' + db.slug + '-' + TAG + '.master.filedb.json', type: 'application/json;charset=utf-8', text: JSON.stringify(payload, null, 1) };
  }
  async function importDatabase(text) {
    let data;
    try { data = JSON.parse(String(text || '')); } catch (e) { throw err(400, 'That file is not JSON. Pick a FileCraft database file.'); }
    if (!data || data.app !== 'filecraft') throw err(400, 'That is not a FileCraft database file.');
    const { dbs } = await ensureDefaultDb();
    const baseName = String((data.database && data.database.name) || (data.library && data.library.name) || 'Loaded database').trim().slice(0, 50) || 'Loaded database';
    let name = baseName;
    if (dbs.some((d) => d.name.toLowerCase() === name.toLowerCase())) name = baseName + ' (loaded)';
    for (let i = 2; dbs.some((d) => d.name.toLowerCase() === name.toLowerCase()); i++) name = baseName + ' (loaded ' + i + ')';
    let baseSlug = slugify(name); if (baseSlug === 'default') baseSlug = 'browser-default';
    let slug = baseSlug;
    for (let i = 2; dbs.some((d) => d.slug === slug); i++) slug = baseSlug + '-' + i;
    const rec = newDbRecord(slug, name);
    let maxId = 0;
    const next = () => ++maxId;
    if (data.format === 'filecraft-browser-master' && Array.isArray(data.libraries)) {
      const libIdMap = new Map();
      rec.libraries = data.libraries.map((l) => {
        const nid = next(); libIdMap.set(Number(l.id), nid);
        return Object.assign({}, l, { id: nid, handleKey: '', dbFile: '', dbError: '', source: l.source === 'pull' ? 'pull' : 'browser' });
      });
      const folderByRel = new Map();
      rec.folders = [];
      for (const fo of data.folders || []) {
        const libNew = libIdMap.get(Number(fo.libraryId));
        if (!libNew) continue;
        const nf = Object.assign({}, fo, { id: next(), libraryId: libNew });
        rec.folders.push(nf);
        folderByRel.set(libNew + '\u0000' + fo.relPath, nf.id);
      }
      rec.files = [];
      for (const f of data.files || []) {
        const libNew = libIdMap.get(Number(f.libraryId));
        if (!libNew) continue;
        const rel = normRel(f.relPath || f.name || '');
        const folderRel = f.folderRel != null ? normRel(f.folderRel) : dirOfRel(rel);
        const nf = Object.assign({}, f, { id: next(), libraryId: libNew, relPath: rel, name: f.name || rel.slice(rel.lastIndexOf('/') + 1), folderRel, folderId: folderByRel.get(libNew + '\u0000' + folderRel) || 0 });
        rec.files.push(nf);
      }
      rec.pulls = {};
      for (const [oldLibId, p] of Object.entries(data.pulls || {})) {
        const nid = libIdMap.get(Number(oldLibId));
        if (nid) rec.pulls[nid] = Object.assign({}, p);
      }
      rec.libraries.forEach((l) => {
        const fs = rec.files.filter((f) => f.libraryId === l.id);
        l.fileCount = fs.length; l.totalBytes = fs.reduce((s, f) => s + (f.size || 0), 0);
        l.folderCount = rec.folders.filter((f) => f.libraryId === l.id).length;
        l.textFiles = fs.filter((f) => (f.text || '').length > 0).length; l.ocrFiles = 0;
        l.status = 'ready'; l.error = ''; l.updatedAt = Date.now();
      });
    } else if (data.format === 'filecraft-browser-db' && Array.isArray(data.files)) {
      const libName = (data.library && data.library.name) || name;
      const lib = {
        id: next(), name: libName, slug: slugify(libName) || 'folder', kind: (data.library && data.library.kind) || 'folder', source: 'browser',
        rootPath: (data.library && data.library.rootPath) || libName, ocr: false, status: 'ready', createdAt: Date.now(), updatedAt: Date.now(),
        lastScanAt: (data.library && data.library.lastScanAt) || Date.now(), error: '', fileCount: 0, totalBytes: 0, folderCount: 0, textFiles: 0, ocrFiles: 0, handleKey: '', dbFile: '', dbError: '',
      };
      const relFolderId = new Map();
      const ensureFolder = (rel) => {
        let cur = normRel(rel);
        const chain = [];
        while (cur) { if (!relFolderId.has(cur)) chain.unshift(cur); const i = cur.lastIndexOf('/'); cur = i >= 0 ? cur.slice(0, i) : ''; }
        for (const p of chain) {
          const nfo = { id: next(), libraryId: lib.id, relPath: p, parentRel: dirOfRel(p), name: p.slice(p.lastIndexOf('/') + 1), depth: p.split('/').length };
          relFolderId.set(p, nfo.id); rec.folders.push(nfo);
        }
      };
      rec.folders = [];
      for (const fo of data.folders || []) { const rel = normRel(fo.relPath); if (rel) ensureFolder(rel); }
      rec.files = [];
      for (const f of data.files) {
        const rel = normRel(f.relPath || f.name || '');
        const name2 = f.name || rel.slice(rel.lastIndexOf('/') + 1);
        if (!rel) continue;
        const folderRel = f.folderRel != null ? normRel(f.folderRel) : dirOfRel(rel);
        if (folderRel) ensureFolder(folderRel);
        const txt = String(f.text || '');
        rec.files.push(Object.assign({}, f, {
          id: next(), libraryId: lib.id, libraryName: libName, relPath: rel, name: name2, ext: f.ext || extOf(name2), kind: f.kind || 'other', mime: f.mime || 'application/octet-stream',
          size: Number(f.size) || 0, mtimeMs: Number(f.mtimeMs) || 0, sha256: f.sha256 || null, folderRel, folderId: relFolderId.get(folderRel) || 0,
          text: txt, textSource: f.textSource || (txt ? 'text' : 'none'), textState: f.textState || (txt ? 'ok' : 'none'), textNote: f.textNote || '', textChars: txt.length, note: f.textNote || '', ocr: false,
        }));
      }
      rec.libraries = [lib];
      lib.fileCount = rec.files.length; lib.totalBytes = rec.files.reduce((s, f) => s + f.size, 0); lib.folderCount = rec.folders.length;
      lib.textFiles = rec.files.filter((f) => (f.text || '').length > 0).length; lib.ocrFiles = 0;
    } else {
      throw err(400, 'That FileCraft file has an unknown database format.');
    }
    rec.nextId = maxId + 1;
    await putDb(rec);
    const { dbs: all, def } = await ensureDefaultDb();
    return { database: dbOut(rec, def), slug: rec.slug, name: rec.name, databases: listDatabaseOut(all, def) };
  }
  async function folderFileCtx(libId, dbSlug) {
    const { db } = await resolveDb(dbSlug);
    const lib = db.libraries.find((l) => l.id === Number(libId));
    if (!lib) throw err(404, 'Source not found.');
    const handle = await handleForLib(db, lib);
    return { db, lib, handle };
  }
  async function saveFolderFile(libId, dbSlug) {
    const { db, lib, handle } = await folderFileCtx(libId, dbSlug);
    if (!handle) throw err(409, 'This folder has no folder file link. Use Add folder to make one.');
    const ok = await writeDbFile(db, lib, handle);
    await putDb(db);
    if (!ok) throw err(409, lib.dbError || 'Could not write the database file.');
    return libOut(db, lib);
  }
  async function renameFolderFile(libId, newName, dbSlug, noRecord) {
    const { db, lib, handle } = await folderFileCtx(libId, dbSlug);
    if (!handle) throw err(409, 'This folder has no folder file link. Use Add folder to make one.');
    let clean = String(newName || '').trim().replace(/^.*[\\/]/, '');
    if (!clean) throw err(400, 'Type a file name.');
    if (!/\.filedb\.json$/i.test(clean)) clean += '.filedb.json';
    if (/[\\/:*?"<>|]/.test(clean)) throw err(400, 'Use a plain file name without folders or special characters.');
    if (clean === lib.dbFile) return libOut(db, lib);
    const old = lib.dbFile;
    lib.dbFile = clean;
    const ok = await writeDbFile(db, lib, handle);
    if (!ok) { lib.dbFile = old; throw err(409, lib.dbError || 'Could not write the new database file.'); }
    if (old && typeof handle.removeEntry === 'function') { try { await handle.removeEntry(old); } catch (e) { /* old file is gone or cannot be removed */ } }
    await putDb(db);
    if (!noRecord && old && window.FileCraftUndo) await window.FileCraftUndo.record({ kind: 'dbfile', source: 'dbfile', label: 'Rename the folder database file', dirName: handle.name || lib.name, dirHandle: handle, db: db.slug, libId: lib.id }, [{ oldName: old, newName: clean }]);
    return libOut(db, lib);
  }
  async function deleteFolderFile(libId, dbSlug) {
    const { db, lib, handle } = await folderFileCtx(libId, dbSlug);
    if (!handle || !lib.dbFile) throw err(409, 'This folder has no database file to delete.');
    if (!(await ensurePerm(handle, 'readwrite'))) throw err(403, 'Write access to the folder was not allowed.');
    try { await handle.removeEntry(lib.dbFile); } catch (e) { /* keep the library and clear the link */ }
    lib.dbFile = ''; lib.dbError = '';
    await putDb(db);
    return libOut(db, lib);
  }
  async function loadFolderFile(libId, dbSlug) {
    const { db, lib, handle } = await folderFileCtx(libId, dbSlug);
    if (!handle || !lib.dbFile) throw err(409, 'This folder has no database file to load.');
    if (!(await ensurePerm(handle, 'read'))) throw err(403, 'Read access to the folder was not allowed.');
    let text;
    try { const fh = await handle.getFileHandle(lib.dbFile); const file = await fh.getFile(); text = await file.text(); }
    catch (e) { throw err(404, 'The database file was not found in this folder. Press Save file to make it again.'); }
    let data;
    try { data = JSON.parse(text); } catch (e) { throw err(400, 'The database file is not valid FileCraft JSON.'); }
    if (!data || data.app !== 'filecraft' || data.format !== 'filecraft-browser-db' || !Array.isArray(data.files)) throw err(400, 'That file is not a FileCraft folder database.');
    const relFolderId = new Map();
    const folders = [];
    const ensureFolder = (rel) => {
      let cur = normRel(rel);
      const chain = [];
      while (cur) { if (!relFolderId.has(cur)) chain.unshift(cur); const i = cur.lastIndexOf('/'); cur = i >= 0 ? cur.slice(0, i) : ''; }
      for (const p of chain) {
        if (!relFolderId.has(p)) {
          const nfo = { id: nextId(db), libraryId: lib.id, relPath: p, parentRel: dirOfRel(p), name: p.slice(p.lastIndexOf('/') + 1), depth: p.split('/').length };
          relFolderId.set(p, nfo.id); folders.push(nfo);
        }
      }
    };
    for (const fo of data.folders || []) { const rel = normRel(fo.relPath); if (rel) ensureFolder(rel); }
    const recs = [];
    for (const f of data.files) {
      const rel = normRel(f.relPath || f.name || '');
      if (!rel) continue;
      const name2 = f.name || rel.slice(rel.lastIndexOf('/') + 1);
      const folderRel = f.folderRel != null ? normRel(f.folderRel) : dirOfRel(rel);
      if (folderRel) ensureFolder(folderRel);
      const txt = String(f.text || '');
      recs.push(Object.assign({}, f, {
        id: nextId(db), libraryId: lib.id, libraryName: lib.name, relPath: rel, name: name2, ext: f.ext || extOf(name2), kind: f.kind || 'other', mime: f.mime || 'application/octet-stream',
        size: Number(f.size) || 0, mtimeMs: Number(f.mtimeMs) || 0, sha256: f.sha256 || null, folderRel, folderId: relFolderId.get(folderRel) || 0,
        text: txt, textSource: f.textSource || (txt ? 'text' : 'none'), textState: f.textState || (txt ? 'ok' : 'none'), textNote: f.textNote || '', textChars: txt.length, note: f.textNote || '', ocr: false,
      }));
    }
    db.folders = db.folders.filter((x) => x.libraryId !== lib.id).concat(folders);
    db.files = db.files.filter((x) => x.libraryId !== lib.id).concat(recs);
    lib.fileCount = recs.length; lib.totalBytes = recs.reduce((s, f) => s + f.size, 0); lib.folderCount = folders.length;
    lib.textFiles = recs.filter((f) => (f.text || '').length > 0).length; lib.ocrFiles = 0;
    lib.status = 'ready'; lib.error = ''; lib.lastScanAt = (data.library && data.library.lastScanAt) || Date.now(); lib.updatedAt = Date.now();
    await putDb(db);
    return libOut(db, lib);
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
        return { current: currentOut(db, def), databases: listDatabaseOut(dbs, def) };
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
        return { database: { slug, name, path: 'Saved in this browser' }, current: currentOut(rec, def), databases: listDatabaseOut(all, def) };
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
        if ((target.libraries || []).length) await autoSaveFolderFiles(target);
        await putDb(target);
        const all = await allDbs();
        return { ok: true, database: { slug, name, path: 'Saved in this browser' }, current: currentOut(db, def), databases: listDatabaseOut(all, def) };
      }
      if (method === 'DELETE') {
        const target = dbs.find((d) => d.slug === slug);
        if (!target) throw err(404, 'Database not found.');
        if (slug === def) throw err(400, 'The Master DB cannot be removed. Make another database the primary (Master DB) first.');
        if (isTempDb(target)) throw err(400, 'The Temp store of this browser cannot be removed.');
        await deleteDbRecord(slug);
        for (const key of Array.from(handles.keys())) if (key.indexOf(slug + ':') === 0) { handles.delete(key); try { await deleteHandleRec(key); } catch (e) { /* ignore */ } }
        for (const key of Array.from(memoryFiles.keys())) if (key.indexOf(slug + ':') === 0) memoryFiles.delete(key);
        await deleteBytesPrefix(slug + ':');
        const all = await allDbs();
        /* When the database in use is removed, the next database in use is the primary (Master DB), else the first one left. */
        const cur = db.slug === slug ? (all.find((d) => d.slug === def) || all[0] || db) : db;
        return { ok: true, removed: target.name, current: currentOut(cur, def), databases: listDatabaseOut(all, def), switched: db.slug === slug };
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
      if ((target.libraries || []).length) await autoSaveFolderFiles(target);
      await putDb(target);
      const { dbs, def } = await ensureDefaultDb();
      return { ok: true, from: currentOut(db, def), to: { slug: target.slug, name: target.name }, results, totalFiles: results.reduce((s, r) => s + r.files, 0), databases: listDatabaseOut(dbs, def) };
    }

    if (p === '/api/analysis' && method === 'GET') {
      const { db } = await resolveDb(dbSlug);
      const libraryId = qs.get('library') ? Number(qs.get('library')) : null;
      return analysis(db, { libraryId, path: qs.get('path') || '', minSize: qs.get('minSize'), maxSize: qs.get('maxSize'), olderDays: qs.get('olderDays'), ext: qs.get('ext') || '', exclude: qs.get('exclude') || '' });
    }
    if (p === '/api/snapshots') {
      const { db } = await resolveDb(dbSlug);
      db.snapshots = Array.isArray(db.snapshots) ? db.snapshots : [];
      if (method === 'GET') return { snapshots: db.snapshots.slice().sort((a, b) => b.createdAt - a.createdAt || b.id - a.id).map(snapshotSummary) };
      if (method === 'POST') {
        const libraryId = body.libraryId ? Number(body.libraryId) : null;
        const rec = createSnapshot(db, body.name, libraryId);
        await putDb(db);
        return { snapshot: snapshotSummary(rec), snapshots: db.snapshots.slice().sort((a, b) => b.createdAt - a.createdAt || b.id - a.id).map(snapshotSummary) };
      }
      throw err(405, 'Method not allowed.');
    }
    if (p === '/api/snapshots/compare' && method === 'GET') {
      const { db } = await resolveDb(dbSlug);
      const from = qs.get('from') || '', to = qs.get('to') || '';
      if (!from || !to) throw err(400, 'Pick two snapshots to compare.');
      const libraryId = qs.get('library') ? Number(qs.get('library')) : null;
      return compareSnapshots(db, from, to, libraryId);
    }
    const snapM = /^\/api\/snapshots\/(\d+)$/.exec(p);
    if (snapM && method === 'DELETE') {
      const { db } = await resolveDb(dbSlug);
      db.snapshots = Array.isArray(db.snapshots) ? db.snapshots : [];
      const id = Number(snapM[1]);
      const hit = db.snapshots.find((s) => s.id === id);
      if (!hit) throw err(404, 'Snapshot not found.');
      db.snapshots = db.snapshots.filter((s) => s.id !== id);
      await putDb(db);
      return { ok: true, removed: hit.name, snapshots: db.snapshots.slice().sort((a, b) => b.createdAt - a.createdAt || b.id - a.id).map(snapshotSummary) };
    }

    if (p === '/api/search' && method === 'GET') {
      const { db } = await resolveDb(dbSlug);
      return search(db, { q: qs.get('q') || '', mode: qs.get('mode') || 'all', library: qs.get('library') || '', kind: qs.get('kind') || '', ext: qs.get('ext') || '', sort: qs.get('sort') || 'relevance', limit: qs.get('limit') || 40, offset: qs.get('offset') || 0 });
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

    const lm = /^\/api\/libraries\/(\d+)(?:\/([a-z-]+))?$/.exec(p);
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
          await deleteBytesPrefix(db.slug + ':' + id + ':');
          await autoSaveFolderFiles(db);
          await putDb(db);
          return { ok: true, removed: name, keptFiles: true };
        }
        throw err(405, 'Method not allowed.');
      }
      if (sub === 'savelist' && method === 'GET') return { library: libOut(db, lib), sections: saveList(db, lib) };
      if (sub === 'savelist' && method === 'POST') {
        await runSaveList(db, lib, String((body && body.section) || ''));
        return { library: libOut(db, lib), sections: saveList(db, lib) };
      }
      if (sub === 'rescan' && method === 'POST') {
        if (lib.source === 'pull') throw err(400, 'This source is pulled from another database. Press Pull again to refresh it.');
        return { library: await rescanLibrary(db, lib) };
      }
      if (sub === 'names' && method === 'GET') {
        const files = db.files.filter((f) => f.libraryId === id).map((f) => ({ id: f.id, relPath: f.relPath, name: f.name, folderRel: f.folderRel || '', kind: f.kind || '', size: f.size || 0, ext: f.ext || '', mtime: f.mtimeMs || 0, dup: f.dupGroup ? 1 : 0 }));
        const folders = db.folders.filter((f) => f.libraryId === id).map((f) => ({ id: f.id, relPath: f.relPath, parentRel: f.parentRel || '', name: f.name }));
        return { library: libOut(db, lib), files, folders };
      }
      if (sub === 'clean-names' && method === 'POST') {
        return cleanLibraryNames(db, lib, body.pairs);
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
        await autoSaveFolderFiles(db);
        await putDb(db);
        return { ok: true, library: libOut(db, lib), from: { slug: origin.slug, name: origin.name }, files: result.files, libraryName: result.libraryName, libraryId: result.libraryId };
      }
      if (sub === 'browse' && method === 'GET') {
        const out = browse(db, lib, qs.get('path') || '', qs.get('limit') || 200, qs.get('offset') || 0, qs.get('sort') || 'name');
        if (!out) throw err(404, 'Folder not found in this source. Scan the source again.');
        return out;
      }
      if (sub === 'storage' && method === 'GET') return storage(db, id);
      if (sub === 'analysis' && method === 'GET') return analysis(db, { libraryId: id, path: qs.get('path') || '', minSize: qs.get('minSize'), maxSize: qs.get('maxSize'), olderDays: qs.get('olderDays'), ext: qs.get('ext') || '', exclude: qs.get('exclude') || '' });
      throw err(404, 'Not found.');
    }
    throw err(404, 'Not found.');
  }

  async function api(input, opts, dbSlug) {
    const method = String((opts && opts.method) || 'GET').toUpperCase();
    try {
      if (method === 'GET') return await route(input, opts, dbSlug);
      return await dbChange(() => route(input, opts, dbSlug));
    } catch (e) { if (e && typeof e.status !== 'number') e.status = 500; throw e; }
  }

  /* ---------- temp store: loaded case files kept in this browser ---------- */
  const TEMP_IDB = 'filecraft-temp';
  const TEMP_STORE = 'items';
  let tempIdbPromise = null;
  function tempIdb() {
    if (!tempIdbPromise) {
      tempIdbPromise = new Promise((resolve, reject) => {
        let req;
        try { req = indexedDB.open(TEMP_IDB, 1); } catch (e) { reject(e); return; }
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains(TEMP_STORE)) d.createObjectStore(TEMP_STORE, { keyPath: 'key' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Temp storage is not available.'));
        req.onblocked = () => reject(new Error('Temp storage is blocked by another tab.'));
      });
    }
    return tempIdbPromise;
  }
  async function tempReq(mode, fn) {
    const d = await tempIdb();
    return new Promise((resolve, reject) => {
      let req;
      try { req = fn(d.transaction(TEMP_STORE, mode).objectStore(TEMP_STORE)); } catch (e) { reject(e); return; }
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Temp storage failed.'));
    });
  }
  async function tempList() {
    const rows = await tempReq('readonly', (s) => s.getAll());
    return (rows || []).map((r) => Object.assign({}, r)).sort((a, b) => (a.seq || 0) - (b.seq || 0));
  }
  async function tempPut(rec) {
    if (!rec || typeof rec !== 'object') throw err(400, 'Bad temp record.');
    if (!rec.key) rec.key = 't' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    rec.savedAt = Date.now();
    await tempReq('readwrite', (s) => s.put(rec));
    return rec.key;
  }
  async function tempUpdate(key, patch) {
    const d = await tempIdb();
    return new Promise((resolve, reject) => {
      let out = null;
      const tx = d.transaction(TEMP_STORE, 'readwrite');
      const store = tx.objectStore(TEMP_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) { out = null; return; }
        Object.assign(cur, patch || {});
        cur.savedAt = Date.now();
        out = cur;
        store.put(cur);
      };
      req.onerror = () => reject(req.error || new Error('Temp storage failed.'));
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error || new Error('Temp storage failed.'));
      tx.onabort = () => reject(tx.error || new Error('Temp storage failed.'));
    });
  }
  async function tempDelete(key) { if (!key) return; await tempReq('readwrite', (s) => s.delete(key)); }
  async function tempClear() { await tempReq('readwrite', (s) => s.clear()); }

  /* ---------- document history: remembered folders (handles and file list) and viewed documents ---------- */
  function histFolderOut(rec) {
    if (!rec) return null;
    const files = Array.isArray(rec.files) ? rec.files : [];
    return { id: rec.id, name: rec.name || 'Folder', addedAt: rec.addedAt || 0, lastUsedAt: rec.lastUsedAt || 0, fileCount: Number(rec.fileCount) || files.length, files: files, dirs: Array.isArray(rec.dirs) ? rec.dirs : [], truncated: !!rec.truncated };
  }
  async function histFolders() {
    let rows = [];
    try { rows = await idbReq(STORE_HIST_FOLDERS, 'readonly', (s) => s.getAll()); } catch (e) { rows = []; }
    return (rows || []).filter((r) => r && r.id && r.handle).map(histFolderOut).sort((a, b) => (b.lastUsedAt || b.addedAt || 0) - (a.lastUsedAt || a.addedAt || 0));
  }
  async function histFolderGet(id) {
    if (!id) return null;
    try { return await idbReq(STORE_HIST_FOLDERS, 'readonly', (s) => s.get(String(id))); } catch (e) { return null; }
  }
  /* Remember a folder dropped in FileCraft: keep the folder handle and the list of files in it.
     A folder with the same name is updated, not added twice. */
  async function histFolderSave(handle, files, dirs) {
    if (!handle || handle.kind !== 'directory') return null;
    let rows = [];
    try { rows = await idbReq(STORE_HIST_FOLDERS, 'readonly', (s) => s.getAll()); } catch (e) { rows = []; }
    const list = (files || []).map((x) => ({
      rel: normRel(x && (x.rel || x.name)), name: String((x && (x.name || x.rel)) || '').split('/').pop(),
      size: Number(x && x.size) || 0, mtimeMs: Number(x && x.mtimeMs) || 0,
    })).filter((x) => x.rel);
    let rec = (rows || []).find((r) => r && r.id && r.name === (handle.name || 'Folder'));
    if (!rec) rec = { id: 'hf-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8), name: handle.name || 'Folder', addedAt: Date.now(), files: [], dirs: [] };
    rec.handle = handle;
    rec.files = list.slice(0, HIST_INDEX_MAX);
    rec.fileCount = list.length;
    rec.truncated = list.length > HIST_INDEX_MAX;
    rec.dirs = (dirs || []).slice(0, HIST_INDEX_MAX);
    rec.lastUsedAt = Date.now();
    try { await idbReq(STORE_HIST_FOLDERS, 'readwrite', (s) => s.put(rec)); } catch (e) { return null; }
    return histFolderOut(rec);
  }
  async function histFolderRemove(id) {
    if (!id) return;
    try { await idbReq(STORE_HIST_FOLDERS, 'readwrite', (s) => s.delete(String(id))); } catch (e) { /* ignore */ }
  }
  /* Ask for read access to a remembered folder. ask = true shows the browser permission prompt (call it from a click). */
  async function histFolderPerm(id, mode, ask) {
    const rec = await histFolderGet(id);
    if (!rec || !rec.handle) return { ok: false, state: 'missing' };
    const m = mode === 'readwrite' ? 'readwrite' : 'read';
    try {
      if (typeof rec.handle.queryPermission === 'function') {
        let st = await rec.handle.queryPermission({ mode: m });
        if (ask && st === 'prompt' && typeof rec.handle.requestPermission === 'function') st = await rec.handle.requestPermission({ mode: m });
        if (st === 'granted') { rec.lastUsedAt = Date.now(); try { await idbReq(STORE_HIST_FOLDERS, 'readwrite', (s) => s.put(rec)); } catch (e) { /* ignore */ } }
        return { ok: st === 'granted', state: st };
      }
      return { ok: true, state: 'granted' };
    } catch (e) { return { ok: false, state: 'error', error: (e && e.message) || String(e) }; }
  }
  async function histFolderHandle(id, ask) {
    const rec = await histFolderGet(id);
    if (!rec || !rec.handle) return null;
    if (ask) { if (!(await ensurePerm(rec.handle, 'read'))) return null; }
    return rec.handle;
  }
  async function histFolderFile(id, rel) {
    const rec = await histFolderGet(id);
    if (!rec || !rec.handle) throw err(404, 'This folder is not remembered in this browser now.');
    if (!(await ensurePerm(rec.handle, 'read'))) throw err(409, 'Allow access to the folder "' + rec.name + '" again, then open the file.');
    const parts = normRel(rel).split('/').filter(Boolean);
    if (!parts.length) throw err(400, 'Bad file path.');
    try {
      let dir = rec.handle;
      for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i]);
      const fh = await dir.getFileHandle(parts[parts.length - 1]);
      return await fh.getFile();
    } catch (e) { throw err(404, 'The file "' + parts[parts.length - 1] + '" is no longer in the folder "' + rec.name + '".'); }
  }
  /* Read a remembered folder again from its handle: update the file list and return the text of its text files
     (up to opts.maxFiles files, opts.maxBytes bytes, opts.maxFileBytes for one file). No permission prompt here. */
  async function histFolderScan(id, opts, onProgress) {
    const rec = await histFolderGet(id);
    if (!rec || !rec.handle) return { id: id, name: '', error: 'This folder is not remembered in this browser now.', docs: [], scanned: 0, textFiles: 0, skipped: 0, total: 0, truncated: false, files: [], dirs: [] };
    const o = opts || {};
    const maxFiles = Math.max(1, Number(o.maxFiles) || 500), maxBytes = Math.max(1024, Number(o.maxBytes) || 32 * 1024 * 1024), maxFileBytes = Math.max(1024, Number(o.maxFileBytes) || 2 * 1024 * 1024);
    let st = 'granted';
    try { if (typeof rec.handle.queryPermission === 'function') st = await rec.handle.queryPermission({ mode: 'read' }); } catch (e) { st = 'error'; }
    if (st !== 'granted') return { id: id, name: rec.name || '', needAccess: true, state: st, docs: [], scanned: 0, textFiles: 0, skipped: 0, total: Number(rec.fileCount) || 0, truncated: false, files: rec.files || [], dirs: rec.dirs || [] };
    const walked = { files: [], dirs: [], errors: [] };
    try { await walkHandle(rec.handle, '', walked, null); } catch (e) { return { id: id, name: rec.name || '', error: (e && e.message) || String(e), docs: [], scanned: 0, textFiles: 0, skipped: 0, total: 0, truncated: false, files: rec.files || [], dirs: rec.dirs || [] }; }
    walked.files.sort((a, b) => a.rel.localeCompare(b.rel));
    rec.files = walked.files.slice(0, HIST_INDEX_MAX).map((x) => ({ rel: x.rel, name: x.file.name, size: x.file.size || 0, mtimeMs: x.file.lastModified || 0 }));
    rec.fileCount = walked.files.length; rec.truncated = walked.files.length > HIST_INDEX_MAX;
    rec.dirs = walked.dirs.slice(0, HIST_INDEX_MAX); rec.lastUsedAt = Date.now(); rec.error = '';
    try { await idbReq(STORE_HIST_FOLDERS, 'readwrite', (s) => s.put(rec)); } catch (e) { /* ignore */ }
    const docs = [];
    let scanned = 0, textFiles = 0, bytesRead = 0, skipped = 0, truncated = false;
    const total = walked.files.length;
    for (const it of walked.files) {
      if (scanned >= maxFiles || bytesRead >= maxBytes) { truncated = true; break; }
      scanned++;
      const name = it.file.name, ext = extOf(name);
      const base = { key: id + ':' + it.rel, folderId: id, folderName: rec.name || '', rel: it.rel, name: name, size: it.file.size || 0, mtimeMs: it.file.lastModified || 0 };
      if (typeof onProgress === 'function' && scanned % 10 === 0) { try { onProgress({ id: id, name: rec.name || '', done: scanned, total: Math.min(total, maxFiles), file: it.rel }); } catch (e) { /* ignore */ } }
      /* Build 114: every scanned file is a name hit (name and path); text files also match on content. */
      if (!TEXT_EXT.has(ext)) { docs.push(Object.assign({}, base, { text: '', nameOnly: true })); continue; }
      if ((it.file.size || 0) > maxFileBytes) { skipped++; docs.push(Object.assign({}, base, { text: '', nameOnly: true, tooBig: true })); continue; }
      let text = '';
      try {
        const buf = await it.file.arrayBuffer();
        bytesRead += buf.byteLength || 0;
        text = new TextDecoder('utf-8').decode(buf).replace(/\u0000/g, '');
        if (ext === 'html' || ext === 'htm' || ext === 'xml') text = text.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
        text = text.replace(/\s+/g, ' ').trim().slice(0, 200000);
      } catch (e) { skipped++; docs.push(Object.assign({}, base, { text: '', nameOnly: true })); continue; }
      if (text) { docs.push(Object.assign({}, base, { text: text })); textFiles++; }
      else docs.push(Object.assign({}, base, { text: '', nameOnly: true }));
    }
    return { id: id, name: rec.name || '', docs: docs, scanned: scanned, textFiles: textFiles, skipped: skipped, total: total, truncated: truncated || total > scanned, files: rec.files || [], dirs: rec.dirs || [] };
  }
  async function histViews() {
    let rows = [];
    try { rows = await idbReq(STORE_HIST_VIEWS, 'readonly', (s) => s.getAll()); } catch (e) { rows = []; }
    return (rows || []).filter((r) => r && r.id).sort((a, b) => (b.lastViewedAt || 0) - (a.lastViewedAt || 0));
  }
  /* Add or update one viewed document. Returns the saved row (with the new view time and count). */
  async function histViewPut(rec) {
    if (!rec || !rec.id) return null;
    const id = String(rec.id);
    let cur = null;
    try { cur = await idbReq(STORE_HIST_VIEWS, 'readonly', (s) => s.get(id)); } catch (e) { cur = null; }
    const now = Date.now();
    const out = Object.assign({ count: 0, firstViewedAt: now }, cur || {}, rec, { id: id, count: ((cur && cur.count) || 0) + 1, lastViewedAt: now, firstViewedAt: (cur && cur.firstViewedAt) || now });
    try { await idbReq(STORE_HIST_VIEWS, 'readwrite', (s) => s.put(out)); } catch (e) { return null; }
    try {
      const keys = await idbReq(STORE_HIST_VIEWS, 'readonly', (s) => s.getAllKeys());
      if (keys && keys.length > HIST_VIEWS_MAX) {
        const all = await histViews();
        for (const old of all.slice(HIST_VIEWS_MAX)) await idbReq(STORE_HIST_VIEWS, 'readwrite', (s) => s.delete(String(old.id)));
      }
    } catch (e) { /* the list is capped again on the next view */ }
    return out;
  }
  async function histViewRemove(id) { if (!id) return; try { await idbReq(STORE_HIST_VIEWS, 'readwrite', (s) => s.delete(String(id))); } catch (e) { /* ignore */ } }
  async function histViewsClear() { try { await idbReq(STORE_HIST_VIEWS, 'readwrite', (s) => s.clear()); } catch (e) { /* ignore */ } }

  window.FileCraftBrowser = {
    api, readFile, openBlob, libraryFiles, exportFile, accessNeeded, allowAccess, unlinked,
    reconnect: (s, id, h) => dbChange(() => reconnect(s, id, h)),
    parseDbFile, readFolderDbFile, folderFileList, exportDatabase,
    addFolderFromHandle: (h, s, p) => dbChange(() => addFolderFromHandle(h, s, p)),
    addFolderFromFiles: (n, e, s, p, o) => dbChange(() => addFolderFromFiles(n, e, s, p, o)),
    useFolderDatabase: (h, f, t, s, o) => dbChange(() => useFolderDatabase(h, f, t, s, o)),
    useFolderDatabaseFromFiles: (f, d, n, t, s, o) => dbChange(() => useFolderDatabaseFromFiles(f, d, n, t, s, o)),
    saveAll: (s) => dbChange(() => saveAll(s)),
    clearData: (s) => dbChange(() => clearData(s)),
    setDefault: (s) => dbChange(() => setDefault(s)),
    importDatabase: (t) => dbChange(() => importDatabase(t)),
    saveFolderFile: (id, s) => dbChange(() => saveFolderFile(id, s)),
    renameFolderFile: (id, n, s, noRecord) => dbChange(() => renameFolderFile(id, n, s, noRecord)),
    restoreNames: (slug, id, steps) => dbChange(() => restoreNames(slug, id, steps)),
    deleteFolderFile: (id, s) => dbChange(() => deleteFolderFile(id, s)),
    loadFolderFile: (id, s) => dbChange(() => loadFolderFile(id, s)),
    tempList, tempPut, tempUpdate, tempDelete, tempClear,
    histFolders, histFolderSave, histFolderRemove, histFolderPerm, histFolderHandle, histFolderFile, histFolderScan,
    histViews, histViewPut, histViewRemove, histViewsClear,
    tempDbName: tempName,
    defaultSlug: () => lsGet(DEFAULT_KEY, ''),
    tag: () => TAG,
  };
})();
