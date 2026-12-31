/* FileCraft library — SQLite store.
   One local database holds the catalog, the folder tree, extracted text and the
   FTS5 search index. All SQL stays in this file so another database can replace
   it later without a change to the scanner, HTTP API or browser page. */
'use strict';

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA_VERSION = 1;
const IMAGE_EXTS_SQL = "('png','jpg','jpeg','tif','tiff','bmp','webp','gif')";

function buildFtsQuery(q, mode) {
  const tokens = (String(q == null ? '' : q).match(/[\p{L}\p{N}_]+/gu) || [])
    .filter((t) => t.length <= 80).slice(0, 12);
  if (!tokens.length) return '';
  if (mode === 'phrase') return '"' + tokens.join(' ') + '"';
  const parts = tokens.map((t) => '"' + t.replace(/"/g, '""') + '"*');
  if (mode === 'name') return parts.map((p) => 'name : ' + p).join(' AND ');
  return parts.join(' AND ');
}

function mapFolder(r) {
  return { id: r.id, name: r.name, relPath: r.rel_path, fileCount: r.file_count || 0, totalBytes: r.total_bytes || 0 };
}
function folderOfStore(relPath) {
  const s = String(relPath || '');
  const i = s.lastIndexOf('/');
  return i >= 0 ? s.slice(0, i) : '';
}
function escapeLike(s) {
  return String(s || '').replace(/[\\%_]/g, '\\$&');
}
function mapFileRow(r) {
  const out = {
    id: r.id, libraryId: r.library_id, folderId: r.folder_id, name: r.name, relPath: r.rel_path,
    ext: r.ext, kind: r.kind, mime: r.mime, size: r.size, mtimeMs: r.mtime_ms, sha256: r.sha256 || null,
    textSource: r.text_source || 'none', textState: r.text_state || 'none', textChars: r.text_chars || 0,
    ocr: Boolean(r.ocr), note: r.text_note || '',
  };
  if (r.library_name !== undefined) out.libraryName = r.library_name;
  if (r.rank !== undefined) out.rank = r.rank;
  if (r.snippet !== undefined) out.snippet = r.snippet || '';
  return out;
}

/* ---------- TreeSize-style analysis helpers (shared shape with browser backend) ---------- */
function normRel(s) { return String(s == null ? '' : s).replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''); }
function dirOf(rel) { const r = normRel(rel); const i = r.lastIndexOf('/'); return i >= 0 ? r.slice(0, i) : ''; }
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
    path: normRel(o.path),
    minSize: num(o.minSize), maxSize: num(o.maxSize), olderDays: num(o.olderDays),
    ext: String(o.ext || '').trim(), exclude: String(o.exclude || '').trim(),
  };
}
function rowMatchesAnalysis(f, opt, now, excludes) {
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
function buildAnalysisRows(rows, filters, now) {
  const scopePath = normRel(filters.path);
  const folderMap = new Map();
  const addFolder = (rel, size) => {
    let cur = rel;
    while (cur && cur !== scopePath) {
      if (!folderMap.has(cur)) folderMap.set(cur, { relPath: cur, name: cur.slice(cur.lastIndexOf('/') + 1), parentRel: dirOf(cur), size: 0, files: 0 });
      const fo = folderMap.get(cur); fo.size += size; fo.files += 1;
      const i = cur.lastIndexOf('/'); cur = i >= 0 ? cur.slice(0, i) : '';
      if (scopePath && !(cur === scopePath || cur.startsWith(scopePath + '/'))) break;
    }
  };
  const withFolder = rows.map((r) => {
    const relPath = normRel(r.relPath);
    const folderRel = r.folderRel != null ? normRel(r.folderRel) : dirOf(relPath);
    if (folderRel) addFolder(folderRel, r.size || 0);
    return Object.assign({}, r, { relPath, folderRel });
  });
  const childrenByParent = new Map();
  for (const fo of folderMap.values()) {
    if (scopePath && !(fo.relPath === scopePath || fo.relPath.startsWith(scopePath + '/'))) continue;
    if (fo.relPath === scopePath) continue;
    const key = fo.parentRel;
    if (!childrenByParent.has(key)) childrenByParent.set(key, []);
    childrenByParent.get(key).push(fo);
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
    const kept = items.slice(0, 23);
    const rest = items.slice(23);
    kept.push({ type: 'other', name: (rest.length) + ' more items', path: '', size: rest.reduce((s, x) => s + (x.size || 0), 0), count: rest.length });
    items = kept;
  }
  return {
    totals: { files: totalFiles, bytes: totalBytes, folders: folders.length, zeroByte: withFolder.filter((r) => !(r.size > 0)).length },
    folders, types, ages, largest, oldest,
    treemap: { path: scopePath, items },
  };
}
function compareSnapshotEntries(fromName, fromEntries, toName, toEntries) {
  const mapOf = (list) => { const m = new Map(); for (const e of list || []) m.set((e.library || '') + '\u0000' + normRel(e.relPath), e); return m; };
  const a = mapOf(fromEntries), b = mapOf(toEntries);
  const added = [], removed = [], grown = [], shrunk = [];
  for (const [k, e] of b) {
    if (!a.has(k)) added.push({ library: e.library || '', relPath: normRel(e.relPath), size: e.size || 0 });
  }
  for (const [k, e] of a) {
    if (!b.has(k)) { removed.push({ library: e.library || '', relPath: normRel(e.relPath), size: e.size || 0 }); continue; }
    const n = b.get(k);
    const delta = (n.size || 0) - (e.size || 0);
    if (delta > 0) grown.push({ library: n.library || '', relPath: normRel(n.relPath), from: e.size || 0, to: n.size || 0, delta });
    else if (delta < 0) shrunk.push({ library: n.library || '', relPath: normRel(n.relPath), from: e.size || 0, to: n.size || 0, delta });
  }
  const byAbs = (x, y) => Math.abs(y.delta || y.size || 0) - Math.abs(x.delta || x.size || 0);
  added.sort(byAbs); removed.sort(byAbs); grown.sort(byAbs); shrunk.sort(byAbs);
  const sum = (list) => list.reduce((s, x) => s + (x.size || 0), 0);
  const fromBytes = (fromEntries || []).reduce((s, x) => s + (x.size || 0), 0);
  const toBytes = (toEntries || []).reduce((s, x) => s + (x.size || 0), 0);
  return {
    from: { name: fromName }, to: { name: toName },
    summary: {
      fromFiles: (fromEntries || []).length, toFiles: (toEntries || []).length, fromBytes, toBytes, bytesDelta: toBytes - fromBytes,
      addedCount: added.length, removedCount: removed.length, grownCount: grown.length, shrunkCount: shrunk.length, changedCount: added.length + removed.length + grown.length + shrunk.length,
    },
    added: added.slice(0, 50), removed: removed.slice(0, 50), grown: grown.slice(0, 50), shrunk: shrunk.slice(0, 50),
  };
}

class CatalogStore {
  constructor({ dataDir }) {
    this.dataDir = dataDir;
    fs.mkdirSync(dataDir, { recursive: true });
    this.dbPath = path.join(dataDir, 'catalog.db');
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-32000;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT OR IGNORE INTO meta(key, value) VALUES ('schema_version', '${SCHEMA_VERSION}'), ('engine', 'sqlite-fts5');
      CREATE TABLE IF NOT EXISTS libraries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL DEFAULT 'folder',
        source TEXT NOT NULL DEFAULT 'scan',
        root_path TEXT NOT NULL,
        ocr INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_scan_at INTEGER,
        status TEXT NOT NULL DEFAULT 'queued',
        error TEXT
      );
      CREATE TABLE IF NOT EXISTS folders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
        parent_id INTEGER,
        name TEXT NOT NULL,
        rel_path TEXT NOT NULL,
        depth INTEGER NOT NULL DEFAULT 0,
        file_count INTEGER NOT NULL DEFAULT 0,
        total_bytes INTEGER NOT NULL DEFAULT 0,
        UNIQUE(library_id, rel_path)
      );
      CREATE TABLE IF NOT EXISTS files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
        folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        rel_path TEXT NOT NULL,
        ext TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT 'other',
        mime TEXT NOT NULL DEFAULT 'application/octet-stream',
        size INTEGER NOT NULL DEFAULT 0,
        mtime_ms INTEGER NOT NULL DEFAULT 0,
        sha256 TEXT,
        text_source TEXT NOT NULL DEFAULT 'none',
        text_chars INTEGER NOT NULL DEFAULT 0,
        text_state TEXT NOT NULL DEFAULT 'none',
        text_note TEXT,
        ocr INTEGER NOT NULL DEFAULT 0,
        scanned_at INTEGER NOT NULL,
        UNIQUE(library_id, rel_path)
      );
      CREATE INDEX IF NOT EXISTS idx_files_library_folder ON files(library_id, folder_id);
      CREATE INDEX IF NOT EXISTS idx_files_library_ext ON files(library_id, ext);
      CREATE INDEX IF NOT EXISTS idx_files_sha ON files(sha256);
      CREATE INDEX IF NOT EXISTS idx_files_size ON files(size);
      CREATE INDEX IF NOT EXISTS idx_files_mtime ON files(mtime_ms);
      CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(library_id, parent_id);
      CREATE TABLE IF NOT EXISTS file_text (
        file_id INTEGER PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE,
        text TEXT NOT NULL
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS files_fts USING fts5(
        name, rel_path, text,
        tokenize = 'unicode61 remove_diacritics 2'
      );
      CREATE TABLE IF NOT EXISTS pull_links (
        library_id INTEGER PRIMARY KEY REFERENCES libraries(id) ON DELETE CASCADE,
        origin_db TEXT NOT NULL,
        origin_db_name TEXT NOT NULL,
        origin_library_slug TEXT NOT NULL,
        origin_library_name TEXT NOT NULL,
        selection TEXT NOT NULL DEFAULT '[]',
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        scope TEXT NOT NULL DEFAULT '',
        data TEXT NOT NULL
      );
    `);

    const p = (sql) => this.db.prepare(sql);
    this.sFindFile = p('SELECT id FROM files WHERE library_id = ? AND rel_path = ?');
    this.sInsertFile = p(`INSERT INTO files (library_id, folder_id, name, rel_path, ext, kind, mime, size, mtime_ms, sha256, text_source, text_chars, text_state, text_note, ocr, scanned_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    this.sUpdateFile = p(`UPDATE files SET folder_id = ?, name = ?, ext = ?, kind = ?, mime = ?, size = ?, mtime_ms = ?, sha256 = ?, text_source = ?, text_chars = ?, text_state = ?, text_note = ?, ocr = ?, scanned_at = ? WHERE id = ?`);
    this.sFtsDel = p('DELETE FROM files_fts WHERE rowid = ?');
    this.sFtsIns = p('INSERT INTO files_fts(rowid, name, rel_path, text) VALUES (?, ?, ?, ?)');
    this.sTextDel = p('DELETE FROM file_text WHERE file_id = ?');
    this.sTextUpsert = p('INSERT INTO file_text(file_id, text) VALUES (?, ?) ON CONFLICT(file_id) DO UPDATE SET text = excluded.text');
    this._txnDepth = 0;
    this.recoverInterrupted();
  }

  recoverInterrupted() {
    this.db.prepare("UPDATE libraries SET status = 'error', error = ? WHERE status IN ('queued', 'scanning', 'ocr')")
      .run('The server stopped during the last scan. Scan again.');
  }

  close() {
    try { this.db.close(); } catch (e) { /* ignore */ }
  }

  version() {
    try { return this.db.prepare('SELECT sqlite_version() AS v').get().v; } catch (e) { return ''; }
  }

  transaction(fn) {
    if (this._txnDepth > 0) return fn();
    this.db.exec('BEGIN IMMEDIATE');
    this._txnDepth++;
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch (e2) { /* ignore */ }
      throw e;
    } finally {
      this._txnDepth--;
    }
  }

  /* ---------- libraries ---------- */
  listLibraries() {
    const rows = this.db.prepare(`
      SELECT l.*,
        (SELECT COUNT(*) FROM files f WHERE f.library_id = l.id) AS file_count,
        (SELECT COALESCE(SUM(f.size), 0) FROM files f WHERE f.library_id = l.id) AS total_bytes,
        (SELECT COUNT(*) FROM folders f WHERE f.library_id = l.id) AS folder_count,
        (SELECT COUNT(*) FROM files f WHERE f.library_id = l.id AND f.text_chars > 0) AS text_files,
        (SELECT COUNT(*) FROM files f WHERE f.library_id = l.id AND f.text_source = 'ocr' AND f.text_chars > 0) AS ocr_files
      FROM libraries l ORDER BY l.id
    `).all();
    const links = this.pullLinks();
    return rows.map((r) => {
      const out = this.mapLibrary(r);
      const p = links.get(out.id);
      if (p) out.pull = { originDb: p.originDb, originDbName: p.originDbName, originLibrarySlug: p.originLibrarySlug, originLibraryName: p.originLibraryName, selectionCount: p.selection.length };
      return out;
    });
  }

  getLibrary(id) {
    const r = this.db.prepare(`
      SELECT l.*,
        (SELECT COUNT(*) FROM files f WHERE f.library_id = l.id) AS file_count,
        (SELECT COALESCE(SUM(f.size), 0) FROM files f WHERE f.library_id = l.id) AS total_bytes,
        (SELECT COUNT(*) FROM folders f WHERE f.library_id = l.id) AS folder_count,
        (SELECT COUNT(*) FROM files f WHERE f.library_id = l.id AND f.text_chars > 0) AS text_files,
        (SELECT COUNT(*) FROM files f WHERE f.library_id = l.id AND f.text_source = 'ocr' AND f.text_chars > 0) AS ocr_files
      FROM libraries l WHERE l.id = ?
    `).get(id);
    if (!r) return null;
    const out = this.mapLibrary(r);
    const p = this.getPullLink(id);
    if (p) out.pull = { originDb: p.originDb, originDbName: p.originDbName, originLibrarySlug: p.originLibrarySlug, originLibraryName: p.originLibraryName, selectionCount: p.selection.length };
    return out;
  }

  pullLinks() {
    const map = new Map();
    const rows = this.db.prepare('SELECT * FROM pull_links').all();
    for (const r of rows) {
      let selection = [];
      try { selection = JSON.parse(r.selection || '[]'); } catch (e) { selection = []; }
      if (!Array.isArray(selection)) selection = [];
      map.set(r.library_id, {
        originDb: r.origin_db, originDbName: r.origin_db_name, originLibrarySlug: r.origin_library_slug,
        originLibraryName: r.origin_library_name, selection, updatedAt: r.updated_at,
      });
    }
    return map;
  }

  getPullLink(libraryId) {
    return this.pullLinks().get(Number(libraryId)) || null;
  }

  findPullLibrary(originDb, originLibrarySlug) {
    const r = this.db.prepare('SELECT library_id FROM pull_links WHERE origin_db = ? AND origin_library_slug = ? ORDER BY library_id LIMIT 1').get(String(originDb), String(originLibrarySlug));
    return r ? r.library_id : null;
  }

  setPullLink(libraryId, info) {
    const now = Date.now();
    this.db.prepare(`INSERT INTO pull_links (library_id, origin_db, origin_db_name, origin_library_slug, origin_library_name, selection, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(library_id) DO UPDATE SET origin_db = excluded.origin_db, origin_db_name = excluded.origin_db_name,
        origin_library_slug = excluded.origin_library_slug, origin_library_name = excluded.origin_library_name,
        selection = excluded.selection, updated_at = excluded.updated_at`)
      .run(libraryId, info.originDb, info.originDbName, info.originLibrarySlug, info.originLibraryName, JSON.stringify(info.selection || []), now);
  }

  updatePullLibrary(id, { name, kind, rootPath }) {
    this.db.prepare('UPDATE libraries SET name = ?, kind = ?, root_path = ?, updated_at = ? WHERE id = ?')
      .run(name, kind, rootPath, Date.now(), id);
  }

  mapLibrary(r) {
    return {
      id: r.id, name: r.name, slug: r.slug, kind: r.kind, source: r.source, rootPath: r.root_path,
      ocr: Boolean(r.ocr), createdAt: r.created_at, updatedAt: r.updated_at, lastScanAt: r.last_scan_at || null,
      status: r.status, error: r.error || '', fileCount: r.file_count || 0, totalBytes: r.total_bytes || 0,
      folderCount: r.folder_count || 0, textFiles: r.text_files || 0, ocrFiles: r.ocr_files || 0,
    };
  }

  slugExists(slug) {
    return Boolean(this.db.prepare('SELECT 1 AS n FROM libraries WHERE slug = ?').get(slug));
  }

  createLibrary({ name, slug, kind, source, rootPath, ocr, status }) {
    const now = Date.now();
    const r = this.db.prepare(`INSERT INTO libraries (name, slug, kind, source, root_path, ocr, created_at, updated_at, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(name, slug, kind, source, rootPath, ocr ? 1 : 0, now, now, status || 'queued');
    return this.getLibrary(Number(r.lastInsertRowid));
  }

  setStatus(id, status, error) {
    this.db.prepare('UPDATE libraries SET status = ?, error = ?, updated_at = ? WHERE id = ?').run(status, error || null, Date.now(), id);
  }

  deleteLibrary(id) {
    return this.transaction(() => {
      const lib = this.getLibrary(id);
      if (!lib) return null;
      this.db.prepare('DELETE FROM files_fts WHERE rowid IN (SELECT id FROM files WHERE library_id = ?)').run(id);
      this.db.prepare('DELETE FROM libraries WHERE id = ?').run(id);
      return lib;
    });
  }

  /* ---------- folders and files ---------- */
  ensureFolders(libId, libName, dirs) {
    const ins = this.db.prepare('INSERT OR IGNORE INTO folders (library_id, parent_id, name, rel_path, depth) VALUES (?, ?, ?, ?, ?)');
    const ids = new Map();
    for (const r of this.db.prepare('SELECT id, rel_path FROM folders WHERE library_id = ?').all(libId)) ids.set(r.rel_path, r.id);
    let rootId = ids.get('');
    if (rootId != null) {
      this.db.prepare('UPDATE folders SET name = ? WHERE id = ?').run(libName, rootId);
    } else {
      const r = ins.run(libId, null, libName, '', 0);
      rootId = Number(r.lastInsertRowid);
      ids.set('', rootId);
    }
    for (const d of dirs) {
      if (ids.has(d.relPath)) continue;
      const parentId = ids.get(d.parentRel) != null ? ids.get(d.parentRel) : rootId;
      const r = ins.run(libId, parentId, d.name, d.relPath, d.depth);
      ids.set(d.relPath, Number(r.lastInsertRowid));
    }
    return ids;
  }

  existingFiles(libId) {
    const rows = this.db.prepare('SELECT id, rel_path, size, mtime_ms, text_source, text_state, ocr FROM files WHERE library_id = ?').all(libId);
    const map = new Map();
    for (const r of rows) map.set(r.rel_path, { id: r.id, size: r.size, mtimeMs: r.mtime_ms, textSource: r.text_source, textState: r.text_state, ocr: Boolean(r.ocr) });
    return map;
  }

  deleteFileRecord(id) {
    this.sFtsDel.run(id);
    this.sTextDel.run(id);
    this.db.prepare('DELETE FROM files WHERE id = ?').run(id);
  }

  replaceFile(libId, libName, rec) {
    const now = Date.now();
    const text = rec.text || '';
    const chars = text.length;
    const found = this.sFindFile.get(libId, rec.relPath);
    let id;
    if (found) {
      id = found.id;
      this.sUpdateFile.run(rec.folderId, rec.name, rec.ext, rec.kind, rec.mime, rec.size, rec.mtimeMs, rec.sha256 || null,
        rec.textSource || 'none', chars, rec.textState || 'none', rec.textNote || null, rec.ocr ? 1 : 0, now, id);
    } else {
      const r = this.sInsertFile.run(libId, rec.folderId, rec.name, rec.relPath, rec.ext, rec.kind, rec.mime, rec.size, rec.mtimeMs,
        rec.sha256 || null, rec.textSource || 'none', chars, rec.textState || 'none', rec.textNote || null, rec.ocr ? 1 : 0, now);
      id = Number(r.lastInsertRowid);
    }
    this.sFtsDel.run(id);
    this.sFtsIns.run(id, rec.name, libName + '/' + rec.relPath, text);
    if (text) this.sTextUpsert.run(id, text); else this.sTextDel.run(id);
    return id;
  }

  updateFileText(id, info) {
    const row = this.db.prepare('SELECT f.id, f.name, f.rel_path, l.name AS lib_name FROM files f JOIN libraries l ON l.id = f.library_id WHERE f.id = ?').get(id);
    if (!row) return false;
    const text = info.text || '';
    const src = info.source || 'ocr';
    const state = info.state || (text ? 'ok' : 'empty');
    const note = info.note || null;
    const ocr = info.ocr == null ? 1 : (info.ocr ? 1 : 0);
    this.txnMaybe(() => {
      this.db.prepare('UPDATE files SET text_source = ?, text_chars = ?, text_state = ?, text_note = ?, ocr = ? WHERE id = ?').run(src, text.length, state, note, ocr, id);
      this.sFtsDel.run(id);
      this.sFtsIns.run(id, row.name, row.lib_name + '/' + row.rel_path, text);
      if (text) this.sTextUpsert.run(id, text); else this.sTextDel.run(id);
    });
    return true;
  }

  txnMaybe(fn) {
    return this.transaction(fn);
  }

  filesNeedingOcr(libId, { force = false } = {}) {
    const f = force ? 1 : 0;
    const rows = this.db.prepare(`
      SELECT f.*, l.root_path AS root_path, l.name AS lib_name
      FROM files f JOIN libraries l ON l.id = f.library_id
      WHERE f.library_id = ? AND (
        (f.ext IN ${IMAGE_EXTS_SQL} AND (f.ocr = 0 OR ? = 1)) OR
        (f.ext = 'pdf' AND f.text_chars < 20 AND (f.ocr = 0 OR ? = 1))
      )
      ORDER BY f.id
    `).all(libId, f, f);
    return rows.map((r) => Object.assign(mapFileRow(r), { rootPath: r.root_path }));
  }

  /* Recompute recursive folder sizes and file counts. */
  recomputeLibrary(libId) {
    const folders = this.db.prepare('SELECT id, parent_id, depth FROM folders WHERE library_id = ? ORDER BY depth DESC').all(libId);
    const direct = this.db.prepare('SELECT folder_id, COUNT(*) AS c, COALESCE(SUM(size), 0) AS s FROM files WHERE library_id = ? GROUP BY folder_id').all(libId);
    const map = new Map();
    for (const f of folders) map.set(f.id, { parentId: f.parent_id, c: 0, s: 0 });
    for (const d of direct) { const m = map.get(d.folder_id); if (m) { m.c = d.c; m.s = d.s; } }
    for (const f of folders) {
      const m = map.get(f.id);
      if (!m) continue;
      if (m.parentId != null && map.has(m.parentId)) { const p = map.get(m.parentId); p.c += m.c; p.s += m.s; }
    }
    const upd = this.db.prepare('UPDATE folders SET file_count = ?, total_bytes = ? WHERE id = ?');
    for (const [id, m] of map) upd.run(m.c, m.s, id);
  }

  finishScan(libId, when) {
    return this.transaction(() => {
      this.recomputeLibrary(libId);
      this.db.prepare("UPDATE libraries SET status = 'ready', error = NULL, last_scan_at = ?, updated_at = ? WHERE id = ?").run(when, Date.now(), libId);
      return this.getLibrary(libId);
    });
  }

  /* ---------- browse, search, storage ---------- */
  browse(libId, relPath, { limit = 200, offset = 0, sort = 'name' } = {}) {
    const lib = this.getLibrary(libId);
    if (!lib) return null;
    const sortKey = String(sort || 'name');
    const rel = String(relPath || '').replace(/^\/+|\/+$/g, '');
    const folder = this.db.prepare('SELECT id, rel_path FROM folders WHERE library_id = ? AND rel_path = ?').get(libId, rel);
    if (!folder) return null;
    const crumbs = [{ name: lib.name, path: '' }];
    if (rel) {
      const parts = rel.split('/');
      let acc = '';
      for (const part of parts) { acc = acc ? acc + '/' + part : part; crumbs.push({ name: part, path: acc }); }
    }
    const folders = this.db.prepare('SELECT id, name, rel_path, file_count, total_bytes FROM folders WHERE library_id = ? AND parent_id = ? AND rel_path != \'\' ORDER BY name COLLATE NOCASE' + (sortKey === 'name-desc' ? ' DESC' : ' ASC'))
      .all(libId, folder.id).map(mapFolder);
    const totalFiles = this.db.prepare('SELECT COUNT(*) AS n FROM files WHERE library_id = ? AND folder_id = ?').get(libId, folder.id).n;
    const lim = Math.min(500, Math.max(1, Number(limit) || 200));
    const off = Math.max(0, Number(offset) || 0);
    let orderSql = 'f.name COLLATE NOCASE ASC, f.rel_path COLLATE NOCASE ASC';
    if (sortKey === 'name-desc') orderSql = 'f.name COLLATE NOCASE DESC, f.rel_path COLLATE NOCASE DESC';
    else if (sortKey === 'size') orderSql = 'f.size DESC, f.name COLLATE NOCASE ASC';
    else if (sortKey === 'size-asc') orderSql = 'f.size ASC, f.name COLLATE NOCASE ASC';
    else if (sortKey === 'newest') orderSql = 'f.mtime_ms DESC, f.name COLLATE NOCASE ASC';
    else if (sortKey === 'oldest') orderSql = 'f.mtime_ms ASC, f.name COLLATE NOCASE ASC';
    else if (sortKey === 'type') orderSql = 'f.ext COLLATE NOCASE ASC, f.name COLLATE NOCASE ASC';
    const files = this.db.prepare(`SELECT f.*, l.name AS library_name FROM files f JOIN libraries l ON l.id = f.library_id
      WHERE f.library_id = ? AND f.folder_id = ? ORDER BY ${orderSql} LIMIT ? OFFSET ?`)
      .all(libId, folder.id, lim, off).map(mapFileRow);
    return { library: lib, path: rel, crumbs, folders, files, totalFiles, totalFolders: folders.length, offset: off, limit: lim };
  }

  search({ q = '', mode = 'all', libraryId = null, kind = '', ext = '', sort = 'relevance', limit = 40, offset = 0 } = {}) {
    const started = Date.now();
    const ftsQuery = buildFtsQuery(q, mode);
    const from = ftsQuery
      ? 'FROM files_fts JOIN files f ON f.id = files_fts.rowid JOIN libraries l ON l.id = f.library_id'
      : 'FROM files f JOIN libraries l ON l.id = f.library_id';
    const where = [];
    const params = [];
    if (ftsQuery) { where.push('files_fts MATCH ?'); params.push(ftsQuery); }
    if (libraryId) { where.push('f.library_id = ?'); params.push(Number(libraryId)); }
    if (kind) { where.push('f.kind = ?'); params.push(String(kind)); }
    if (ext) { where.push('f.ext = ?'); params.push(String(ext).toLowerCase().replace(/^\./, '')); }
    const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const lim = Math.min(100, Math.max(1, Number(limit) || 40));
    const off = Math.max(0, Number(offset) || 0);
    let orderSql;
    if (sort === 'largest') orderSql = 'f.size DESC, f.name COLLATE NOCASE ASC';
    else if (sort === 'newest') orderSql = 'f.mtime_ms DESC, f.name COLLATE NOCASE ASC';
    else if (sort === 'name') orderSql = 'f.name COLLATE NOCASE ASC, f.rel_path COLLATE NOCASE ASC';
    else orderSql = ftsQuery ? 'rank ASC, f.size DESC' : 'f.name COLLATE NOCASE ASC, f.rel_path COLLATE NOCASE ASC';
    const extra = ftsQuery
      ? "bm25(files_fts, 10.0, 4.0, 1.0) AS rank, snippet(files_fts, -1, char(1), char(2), '…', 24) AS snippet"
      : "0 AS rank, '' AS snippet";
    const total = this.db.prepare('SELECT COUNT(*) AS n ' + from + whereSql).get(...params).n;
    const rows = this.db.prepare(`SELECT f.id, f.library_id, l.name AS library_name, f.folder_id, f.name, f.rel_path, f.ext, f.kind, f.mime,
      f.size, f.mtime_ms, f.sha256, f.text_source, f.text_state, f.text_chars, f.ocr, ${extra} ${from}${whereSql} ORDER BY ${orderSql} LIMIT ? OFFSET ?`)
      .all(...params, lim, off).map(mapFileRow);
    return { q: String(q == null ? '' : q), mode, total, rows, limit: lim, offset: off, tookMs: Date.now() - started, fts: Boolean(ftsQuery) };
  }

  storage(libraryId = null) {
    const scope = libraryId ? 'WHERE f.library_id = ?' : '';
    const params = libraryId ? [Number(libraryId)] : [];
    const totals = this.db.prepare(`SELECT COUNT(*) AS files, COALESCE(SUM(f.size), 0) AS bytes, COALESCE(SUM(CASE WHEN f.text_chars > 0 THEN 1 ELSE 0 END), 0) AS text_files
      FROM files f ${scope}`).get(...params);
    const dupSummary = this.db.prepare(`SELECT COUNT(*) AS groups, COALESCE(SUM(extra), 0) AS extra_files, COALESCE(SUM(wasted), 0) AS wasted FROM (
      SELECT COUNT(*) - 1 AS extra, (COUNT(*) - 1) * f.size AS wasted FROM files f
      ${scope ? scope + ' AND' : 'WHERE'} f.sha256 IS NOT NULL AND f.sha256 != '' AND f.size > 0
      GROUP BY f.sha256, f.size HAVING COUNT(*) > 1
    )`).get(...params);
    const largest = this.db.prepare(`SELECT f.id, f.library_id, l.name AS library_name, f.folder_id, f.name, f.rel_path, f.ext, f.kind, f.mime,
      f.size, f.mtime_ms, f.sha256, f.text_source, f.text_state, f.text_chars, f.ocr ${'FROM'} files f JOIN libraries l ON l.id = f.library_id
      ${scope} ORDER BY f.size DESC, f.name COLLATE NOCASE LIMIT 20`).all(...params).map(mapFileRow);
    const groupRows = this.db.prepare(`SELECT f.sha256, f.size, COUNT(*) AS copies, (COUNT(*) - 1) * f.size AS wasted
      FROM files f ${scope ? scope + ' AND' : 'WHERE'} f.sha256 IS NOT NULL AND f.sha256 != '' AND f.size > 0
      GROUP BY f.sha256, f.size HAVING COUNT(*) > 1 ORDER BY wasted DESC, f.size DESC LIMIT 12`).all(...params);
    const groups = groupRows.map((g) => {
      const gp = [g.sha256, g.size].concat(params);
      const files = this.db.prepare(`SELECT f.id, f.library_id, l.name AS library_name, f.name, f.rel_path, f.size, f.ext, f.kind, f.mime,
        f.mtime_ms, f.text_source, f.text_state, f.text_chars, f.ocr FROM files f JOIN libraries l ON l.id = f.library_id
        WHERE f.sha256 = ? AND f.size = ? ${libraryId ? 'AND f.library_id = ?' : ''} ORDER BY l.name COLLATE NOCASE, f.rel_path COLLATE NOCASE LIMIT 6`).all(...gp).map(mapFileRow);
      return { sha256: g.sha256, size: g.size, copies: g.copies, wasted: g.wasted, files };
    });
    return {
      totals: { files: totals.files, bytes: totals.bytes, textFiles: totals.text_files },
      duplicates: { groups: dupSummary.groups, extraFiles: dupSummary.extra_files, wastedBytes: dupSummary.wasted, list: groups },
      largest,
    };
  }

  /* ---------- files, text and export ---------- */
  getFileMeta(id) {
    const r = this.db.prepare('SELECT f.*, l.name AS library_name, l.root_path, l.slug AS library_slug, l.source AS library_source FROM files f JOIN libraries l ON l.id = f.library_id WHERE f.id = ?').get(id);
    if (!r) return null;
    const out = mapFileRow(r);
    out.rootPath = r.root_path;
    out.librarySlug = r.library_slug;
    out.librarySource = r.library_source;
    const t = this.db.prepare('SELECT text FROM file_text WHERE file_id = ?').get(id);
    out.text = t ? t.text : '';
    return out;
  }

  getFileRaw(id) {
    const r = this.db.prepare('SELECT f.id, f.name, f.rel_path, f.mime, f.size, l.root_path, l.source AS library_source FROM files f JOIN libraries l ON l.id = f.library_id WHERE f.id = ?').get(id);
    if (!r) return null;
    return { id: r.id, name: r.name, relPath: r.rel_path, mime: r.mime, size: r.size, rootPath: r.root_path, librarySource: r.library_source };
  }

  /* Collect files, folders and text for a pull into another database. */
  collectSelection(items, opts = {}) {
    const skipMissing = Boolean(opts.skipMissing);
    if (!Array.isArray(items) || !items.length) throw new Error('Select at least one file or folder.');
    const grouped = new Map();
    for (const raw of items) {
      const libraryId = Number(raw && raw.libraryId);
      const type = raw && (raw.type === 'folder' || raw.type === 'file') ? raw.type : '';
      const relPath = String(raw && raw.relPath != null ? raw.relPath : '').replace(/^\/+|\/+$/g, '');
      if (!Number.isFinite(libraryId) || libraryId <= 0 || !type || !relPath) throw new Error('Bad item in the selection.');
      if (!grouped.has(libraryId)) grouped.set(libraryId, []);
      grouped.get(libraryId).push({ type, relPath });
    }
    const out = [];
    for (const [libraryId, sel] of grouped) {
      const lib = this.getLibrary(libraryId);
      if (!lib) throw new Error('Source not found in this database.');
      const folderRows = this.db.prepare('SELECT rel_path, name, depth FROM folders WHERE library_id = ?').all(libraryId);
      const folderByPath = new Map(folderRows.map((f) => [f.rel_path, f]));
      const needFolders = new Set(['']);
      const seenFiles = new Map();
      const foundSel = [];
      const addAncestors = (relDir) => {
        let acc = relDir;
        while (acc) {
          needFolders.add(acc);
          const i = acc.lastIndexOf('/');
          acc = i >= 0 ? acc.slice(0, i) : '';
        }
      };
      const addFileRow = (r) => {
        if (seenFiles.has(r.rel_path)) return;
        const text = this.db.prepare('SELECT text FROM file_text WHERE file_id = ?').get(r.id);
        seenFiles.set(r.rel_path, Object.assign(mapFileRow(r), { text: text ? text.text : '' }));
        addAncestors(folderOfStore(r.rel_path));
      };
      for (const item of sel) {
        if (item.type === 'file') {
          const r = this.db.prepare('SELECT f.*, l.name AS library_name FROM files f JOIN libraries l ON l.id = f.library_id WHERE f.library_id = ? AND f.rel_path = ?').get(libraryId, item.relPath);
          if (!r) {
            if (skipMissing) continue;
            throw new Error('File not found in the database: ' + item.relPath);
          }
          addFileRow(r);
          foundSel.push(item);
        } else {
          if (!folderByPath.has(item.relPath)) {
            if (skipMissing) continue;
            throw new Error('Folder not found in the database: ' + item.relPath);
          }
          addAncestors(item.relPath);
          const rows = this.db.prepare("SELECT f.*, l.name AS library_name FROM files f JOIN libraries l ON l.id = f.library_id WHERE f.library_id = ? AND f.rel_path LIKE ? ESCAPE '\\'")
            .all(libraryId, escapeLike(item.relPath) + '/%');
          for (const r of rows) addFileRow(r);
          for (const f of folderRows) {
            if (f.rel_path === item.relPath || f.rel_path.indexOf(item.relPath + '/') === 0) needFolders.add(f.rel_path);
          }
          foundSel.push(item);
        }
      }
      if (!foundSel.length) {
        if (skipMissing) continue;
        throw new Error('No files or folders were found in the selection.');
      }
      const dirs = Array.from(needFolders).filter((p) => p !== '' && folderByPath.has(p)).map((p) => {
        const f = folderByPath.get(p);
        const i = p.lastIndexOf('/');
        return { relPath: p, parentRel: i >= 0 ? p.slice(0, i) : '', name: f.name, depth: f.depth };
      }).sort((a, b) => a.depth - b.depth || a.relPath.localeCompare(b.relPath));
      const files = Array.from(seenFiles.values()).map((f) => ({
        folderPath: folderOfStore(f.relPath), relPath: f.relPath, name: f.name, ext: f.ext, kind: f.kind,
        mime: f.mime, size: f.size, mtimeMs: f.mtimeMs, sha256: f.sha256 || null, text: f.text || '',
        textSource: f.textSource || 'none', textState: f.textState || 'none', textNote: f.note || '', ocr: Boolean(f.ocr),
      }));
      out.push({
        library: { id: lib.id, slug: lib.slug, name: lib.name, kind: lib.kind, rootPath: lib.rootPath, ocr: lib.ocr },
        selection: foundSel, dirs, files,
      });
    }
    if (!out.length) throw new Error('None of the selected files or folders were found.');
    return out;
  }

  /* ---------- TreeSize-style analysis and snapshots ---------- */
  analysis(opts) {
    const opt = normalizeAnalysisOpts(opts);
    let lib = null;
    if (opt.libraryId) {
      lib = this.getLibrary(opt.libraryId);
      if (!lib) { const e = new Error('Source not found.'); e.status = 404; throw e; }
    }
    const now = Date.now();
    const params = opt.libraryId ? [opt.libraryId] : [];
    const sql = `SELECT f.id, f.library_id, f.folder_id, l.name AS library_name, f.name, f.rel_path, f.ext, f.kind, f.mime, f.size, f.mtime_ms,
      f.sha256, f.text_source, f.text_state, f.text_chars, f.ocr, f.text_note
      FROM files f JOIN libraries l ON l.id = f.library_id${opt.libraryId ? ' WHERE f.library_id = ?' : ''} ORDER BY l.name COLLATE NOCASE, f.rel_path COLLATE NOCASE`;
    const excludes = excludeRegexes(opt.exclude);
    const rows = [];
    for (const r of this.db.prepare(sql).iterate(...params)) {
      const f = mapFileRow(r);
      f.relPath = normRel(f.relPath);
      if (rowMatchesAnalysis(f, opt, now, excludes)) rows.push(f);
    }
    const out = buildAnalysisRows(rows, opt, now);
    out.scope = { libraryId: opt.libraryId, libraryName: lib ? lib.name : 'All sources', path: opt.path, all: !opt.libraryId };
    out.filters = { minSize: opt.minSize, maxSize: opt.maxSize, olderDays: opt.olderDays, ext: opt.ext, exclude: opt.exclude };
    return out;
  }

  snapshotEntries(libraryId) {
    let lib = null;
    if (libraryId) {
      lib = this.getLibrary(libraryId);
      if (!lib) { const e = new Error('Source not found.'); e.status = 404; throw e; }
    }
    const sql = `SELECT l.name AS library_name, f.rel_path, f.size, f.mtime_ms, f.kind FROM files f JOIN libraries l ON l.id = f.library_id${libraryId ? ' WHERE f.library_id = ?' : ''} ORDER BY l.name COLLATE NOCASE, f.rel_path COLLATE NOCASE`;
    const entries = [];
    for (const r of this.db.prepare(sql).iterate(...(libraryId ? [Number(libraryId)] : []))) {
      entries.push({ library: r.library_name, relPath: normRel(r.rel_path), size: r.size || 0, mtimeMs: r.mtime_ms || 0, kind: r.kind || 'other' });
    }
    return { scope: { libraryId: libraryId ? Number(libraryId) : null, libraryName: lib ? lib.name : 'All sources', all: !libraryId }, entries };
  }

  snapshotSummary(row) {
    let data = { entries: [], scope: {} };
    try { data = JSON.parse(row.data); } catch (e) { /* ignore */ }
    const entries = Array.isArray(data.entries) ? data.entries : [];
    return {
      id: row.id, name: row.name, createdAt: row.created_at, scope: row.scope || '',
      files: entries.length, bytes: entries.reduce((s, x) => s + (x.size || 0), 0),
    };
  }

  createSnapshot(name, libraryId) {
    const { scope, entries } = this.snapshotEntries(libraryId);
    const clean = String(name == null ? '' : name).trim().slice(0, 80) || ('Snapshot ' + new Date().toLocaleString());
    const now = Date.now();
    const info = this.db.prepare('INSERT INTO snapshots(name, created_at, scope, data) VALUES (?, ?, ?, ?)')
      .run(clean, now, scope.libraryName, JSON.stringify({ scope, entries }));
    return this.getSnapshot(Number(info.lastInsertRowid));
  }

  getSnapshot(id) {
    const row = this.db.prepare('SELECT * FROM snapshots WHERE id = ?').get(Number(id));
    if (!row) return null;
    const out = this.snapshotSummary(row);
    try {
      const data = JSON.parse(row.data);
      out.scopeInfo = data.scope || null;
      out.entries = Array.isArray(data.entries) ? data.entries : [];
    } catch (e) { out.entries = []; }
    return out;
  }

  listSnapshots() {
    return this.db.prepare('SELECT * FROM snapshots ORDER BY created_at DESC, id DESC').all().map((r) => this.snapshotSummary(r));
  }

  deleteSnapshot(id) {
    const row = this.db.prepare('SELECT id, name FROM snapshots WHERE id = ?').get(Number(id));
    if (!row) return null;
    this.db.prepare('DELETE FROM snapshots WHERE id = ?').run(Number(id));
    return { id: row.id, name: row.name };
  }

  compareSnapshots(fromRef, toRef, libraryId) {
    const load = (ref) => {
      if (String(ref) === 'current') {
        const cur = this.snapshotEntries(libraryId || null);
        return { name: 'Current', entries: cur.entries };
      }
      const snap = this.getSnapshot(Number(ref));
      if (!snap) { const e = new Error('Snapshot not found.'); e.status = 404; throw e; }
      return { name: snap.name, entries: snap.entries || [] };
    };
    const from = load(fromRef), to = load(toRef);
    const out = compareSnapshotEntries(from.name, from.entries, to.name, to.entries);
    out.from.id = String(fromRef) === 'current' ? 'current' : Number(fromRef);
    out.to.id = String(toRef) === 'current' ? 'current' : Number(toRef);
    return out;
  }

  *exportRows({ libraryId = null, kind = '', includeText = true } = {}) {
    const where = [];
    const params = [];
    if (libraryId) { where.push('f.library_id = ?'); params.push(Number(libraryId)); }
    if (kind) { where.push('f.kind = ?'); params.push(String(kind)); }
    const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const stmt = this.db.prepare(`SELECT f.id, f.library_id, l.name AS library_name, f.name, f.rel_path, f.ext, f.kind, f.mime, f.size, f.mtime_ms,
      f.sha256, f.text_source, f.text_state, f.text_chars, f.ocr, ${includeText ? 'ft.text' : "''"} AS text
      FROM files f JOIN libraries l ON l.id = f.library_id LEFT JOIN file_text ft ON ft.file_id = f.id${whereSql}
      ORDER BY l.name COLLATE NOCASE, f.rel_path COLLATE NOCASE`);
    for (const r of stmt.iterate(...params)) {
      const rel = r.rel_path;
      const cut = rel.lastIndexOf('/');
      yield {
        id: r.id, library: r.library_name, path: r.library_name + '/' + rel, name: r.name,
        folder: cut >= 0 ? rel.slice(0, cut) : '', relPath: rel, ext: r.ext, kind: r.kind, mime: r.mime, size: r.size,
        modified: new Date(r.mtime_ms || 0).toISOString(), sha256: r.sha256 || '', textSource: r.text_source,
        textState: r.text_state, textChars: r.text_chars, ocr: Boolean(r.ocr), text: r.text || '',
      };
    }
  }
}

/* Write one collected selection into a target database as a pulled source. */
function applyPull(target, { originDb, originDbName, group }) {
  const origin = group.library;
  return target.transaction(() => {
    let libId = target.findPullLibrary(originDb, origin.slug);
    let lib = libId ? target.getLibrary(libId) : null;
    if (!lib) {
      const base = ('pull-' + originDb + '-' + origin.slug).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'pull-source';
      let slug = base;
      for (let i = 2; target.slugExists(slug); i++) slug = base + '-' + i;
      lib = target.createLibrary({ name: origin.name, slug, kind: origin.kind, source: 'pull', rootPath: origin.rootPath, ocr: origin.ocr, status: 'ready' });
    } else {
      target.updatePullLibrary(lib.id, { name: origin.name, kind: origin.kind, rootPath: origin.rootPath });
      lib = Object.assign({}, lib, { name: origin.name, kind: origin.kind, rootPath: origin.rootPath });
    }
    const ids = target.ensureFolders(lib.id, lib.name, group.dirs);
    const existing = target.existingFiles(lib.id);
    const keep = new Set(group.files.map((f) => f.relPath));
    for (const [rel, ex] of existing) if (!keep.has(rel)) target.deleteFileRecord(ex.id);
    for (const f of group.files) {
      const folderId = ids.get(f.folderPath) != null ? ids.get(f.folderPath) : ids.get('');
      target.replaceFile(lib.id, lib.name, Object.assign({}, f, { folderId }));
    }
    target.finishScan(lib.id, Date.now());
    target.setPullLink(lib.id, {
      originDb, originDbName, originLibrarySlug: origin.slug, originLibraryName: origin.name, selection: group.selection,
    });
    return { libraryId: lib.id, libraryName: lib.name, files: group.files.length };
  });
}

module.exports = { CatalogStore, buildFtsQuery, SCHEMA_VERSION, applyPull };
