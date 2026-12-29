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
    return rows.map((r) => this.mapLibrary(r));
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
    return r ? this.mapLibrary(r) : null;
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
  browse(libId, relPath, { limit = 200, offset = 0 } = {}) {
    const lib = this.getLibrary(libId);
    if (!lib) return null;
    const rel = String(relPath || '').replace(/^\/+|\/+$/g, '');
    const folder = this.db.prepare('SELECT id, rel_path FROM folders WHERE library_id = ? AND rel_path = ?').get(libId, rel);
    if (!folder) return null;
    const crumbs = [{ name: lib.name, path: '' }];
    if (rel) {
      const parts = rel.split('/');
      let acc = '';
      for (const part of parts) { acc = acc ? acc + '/' + part : part; crumbs.push({ name: part, path: acc }); }
    }
    const folders = this.db.prepare('SELECT id, name, rel_path, file_count, total_bytes FROM folders WHERE library_id = ? AND parent_id = ? AND rel_path != \'\' ORDER BY name COLLATE NOCASE')
      .all(libId, folder.id).map(mapFolder);
    const totalFiles = this.db.prepare('SELECT COUNT(*) AS n FROM files WHERE library_id = ? AND folder_id = ?').get(libId, folder.id).n;
    const lim = Math.min(500, Math.max(1, Number(limit) || 200));
    const off = Math.max(0, Number(offset) || 0);
    const files = this.db.prepare(`SELECT f.*, l.name AS library_name FROM files f JOIN libraries l ON l.id = f.library_id
      WHERE f.library_id = ? AND f.folder_id = ? ORDER BY f.name COLLATE NOCASE, f.rel_path COLLATE NOCASE LIMIT ? OFFSET ?`)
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

module.exports = { CatalogStore, buildFtsQuery, SCHEMA_VERSION };
