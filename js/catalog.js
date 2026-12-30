/* FileCraft — local file library page.
   Talks to the local server (server/server.js). Scans folders or copied drops into
   SQLite, shows the folder tree, searches names and text with FTS5, shows OCR text,
   largest files and duplicates, and exports AI-ready JSONL. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KINDS = (window.FileCraftIdentify && window.FileCraftIdentify.KINDS) || {};
  const KIND_FILTERS = [
    ['image', 'Images'], ['document', 'Documents'], ['sheet', 'Spreadsheets'], ['slides', 'Slides'], ['text', 'Text'], ['code', 'Code'],
    ['data', 'Data'], ['archive', 'Archives'], ['audio', 'Audio'], ['video', 'Video'], ['ebook', 'Ebooks'], ['comic', 'Comics'],
    ['font', 'Fonts'], ['executable', 'Programs'], ['mail', 'Mail'], ['model', '3D models'], ['disk', 'Disk images'], ['other', 'Unknown'],
  ];
  const SEARCH_LIMIT = 40;
  const BROWSE_LIMIT = 100;

  function kindLabel(kind) { return (KINDS[kind] && KINDS[kind].label) || (kind ? kind.charAt(0).toUpperCase() + kind.slice(1) : 'File'); }
  function kindColor(kind) { return (KINDS[kind] && KINDS[kind].color) || '#57534e'; }
  function sourceKindLabel(kind) { return { folder: 'Folder', documents: 'Documents', 'google-drive': 'Google Drive', onedrive: 'OneDrive', drop: 'Dropped folder' }[kind] || 'Folder'; }
  function fmtBytes(n) {
    const v = Number(n) || 0;
    if (v < 1024) return v + ' B';
    const units = ['KB', 'MB', 'GB', 'TB'];
    let x = v / 1024, i = 0;
    while (x >= 1024 && i < units.length - 1) { x /= 1024; i++; }
    return (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)) + ' ' + units[i];
  }
  function fmtDate(ms) { try { return new Date(ms).toLocaleString(); } catch (e) { return String(ms || ''); } }
  function folderOf(rel) { const r = String(rel || ''); const i = r.lastIndexOf('/'); return i >= 0 ? r.slice(0, i) : ''; }
  function pathBase(p) {
    const s = String(p || '').replace(/[\\/]+$/, '');
    const parts = s.split(/[\\/]/);
    return parts[parts.length - 1] || 'Source';
  }
  function isBusy(lib) { return !!(lib && (lib.job || lib.status === 'queued' || lib.status === 'scanning' || lib.status === 'ocr')); }
  function toast(msg) {
    const t = $('fc-toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('on'), 2600);
  }
  function dbSlug() { return L.db || 'default'; }
  function withDb(path, db) {
    const sep = path.indexOf('?') >= 0 ? '&' : '?';
    return path + sep + 'db=' + encodeURIComponent(db || dbSlug());
  }
  async function api(path, opts) {
    if (L.storeMode === 'browser' && window.FileCraftBrowser) return window.FileCraftBrowser.api(path, opts || {}, dbSlug());
    const res = await fetch(withDb(path), opts || {});
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { error: text || res.statusText }; }
    if (!res.ok) { const err = new Error(data.error || ('Request failed (' + res.status + ')')); err.status = res.status; err.data = data; throw err; }
    return data;
  }

  const L = {
    open: false, booted: false, booting: false, health: null, libs: [],
    activeId: null, tab: 'browse', q: '', mode: 'all', kind: '', sort: 'relevance', path: '',
    crumbs: [], folders: [], browseFiles: [], totalFiles: 0,
    rows: [], total: 0, tookMs: 0, searchFts: false,
    loading: false, loadToken: 0, pollTimer: 0, activeWasBusy: false, needLoad: false,
    uploading: false, upload: null, storage: null, textFile: null, textUrl: null, autoName: '',
    db: '', dbs: [], dbBusy: false, sel: new Map(), selTo: '', ctx: null,
    storeMode: 'browser', serverAvailable: false, bootedMode: '',
  };
  function modeDbKey() { return L.storeMode === 'browser' ? 'fc-lib-db-browser' : 'fc-lib-db'; }
  try {
    const savedMode = window.localStorage && localStorage.getItem('fc-lib-mode');
    L.storeMode = savedMode === 'server' ? 'server' : 'browser';
    const savedDb = window.localStorage && localStorage.getItem(modeDbKey());
    L.db = savedDb || (L.storeMode === 'browser' ? '' : 'default');
  } catch (e) { L.db = ''; }

  function activeLib() { return L.libs.find((l) => l.id === L.activeId) || null; }

  /* ---------- selection and storing in another database ---------- */
  function selKey(it) { return Number(it.libraryId) + '|' + it.type + '|' + it.relPath; }
  function isSel(libId, type, relPath) { return L.sel.has(selKey({ libraryId: libId, type, relPath })); }
  function checkHTML(libId, type, relPath, label) {
    const on = isSel(libId, type, relPath);
    return '<label class="fc-lib-pick" title="Select for another database"><input type="checkbox" data-action="lib-sel" data-lib-id="' + Number(libId) + '" data-type="' + esc(type) + '" data-path="' + esc(relPath) + '" aria-label="Select ' + esc(label) + '"' + (on ? ' checked' : '') + '></label>';
  }
  function selectionItems() {
    return Array.from(L.sel.values()).map((it) => ({ libraryId: it.libraryId, type: it.type, relPath: it.relPath }));
  }
  function syncChecks() {
    document.querySelectorAll('input[data-action="lib-sel"]').forEach((cb) => {
      const on = isSel(Number(cb.dataset.libId), cb.dataset.type, cb.dataset.path);
      cb.checked = on;
      const row = cb.closest('.fc-lib-row');
      if (row) row.classList.toggle('sel', on);
    });
  }
  function hideCtx() { const el = $('fc-lib-ctx'); if (el) el.hidden = true; L.ctx = null; }
  function resetSelection() {
    L.sel.clear(); L.selTo = ''; hideCtx(); syncChecks(); updateSelBar();
  }
  function updateSelBar() {
    const bar = $('fc-lib-selbar'); if (!bar) return;
    const n = L.sel.size;
    if (!n) { bar.hidden = true; bar.innerHTML = ''; return; }
    const targets = L.dbs.filter((d) => d.slug !== L.db);
    let html = '<b>' + n + ' selected</b>';
    if (targets.length) {
      const keep = targets.some((d) => d.slug === L.selTo) ? L.selTo : targets[0].slug;
      html += '<label>Store in <select id="fc-lib-sel-db" aria-label="Database to store the selection in">' +
        targets.map((d) => '<option value="' + esc(d.slug) + '"' + (d.slug === keep ? ' selected' : '') + '>' + esc(d.name) + '</option>').join('') +
        '</select></label><button class="btn sm primary" type="button" data-action="lib-store-sel">Store</button>';
    } else {
      html += '<span>Make a second database above to store this selection.</span>';
    }
    html += '<button class="btn sm" type="button" data-action="lib-sel-clear">Clear</button>' +
      '<p class="fc-lib-hint">Stored copies pull from this database. Press Pull again on the copy after a rescan.</p>';
    bar.hidden = false;
    bar.innerHTML = html;
  }
  function showCtx(x, y, target) {
    const el = $('fc-lib-ctx'); if (!el) return;
    const key = selKey(target);
    const useSel = L.sel.size > 0 && L.sel.has(key);
    const items = useSel ? selectionItems() : [{ libraryId: target.libraryId, type: target.type, relPath: target.relPath }];
    L.ctx = { target, items };
    const label = useSel && items.length > 1 ? items.length + ' selected items' : (target.name || target.relPath);
    const targets = L.dbs.filter((d) => d.slug !== L.db);
    let html = '<div class="fc-lib-ctx-head">' + esc(label) + '</div>';
    if (targets.length) {
      html += '<div class="fc-lib-ctx-sub">Store in database</div>';
      for (const d of targets) html += '<button type="button" role="menuitem" data-action="lib-store-ctx" data-db="' + esc(d.slug) + '">' + esc(d.name) + '</button>';
      if (L.sel.size && !useSel) html += '<button type="button" role="menuitem" data-action="lib-ctx-select">Add to selection</button>';
    } else {
      html += '<div class="fc-lib-ctx-sub">Make a second database in the Databases section first.</div>';
    }
    el.innerHTML = html;
    el.hidden = false;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    el.style.left = Math.max(8, Math.min(x, vw - rect.width - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(y, vh - rect.height - 8)) + 'px';
  }
  async function storeInDatabase(toSlug, items) {
    if (L.dbBusy) return;
    if (L.uploading || L.libs.some(isBusy)) { toast('Wait for the current scan or OCR job to finish before you store items.'); return; }
    const list = (items && items.length ? items : selectionItems()).map((it) => ({ libraryId: it.libraryId, type: it.type, relPath: it.relPath }));
    if (!list.length) { toast('Select at least one file or folder.'); return; }
    if (!toSlug) { toast('Pick a database to store the selection in.'); return; }
    if (toSlug === L.db) { toast('Pick a different database. Those items are already in "' + ((dbInfo(L.db) || {}).name || L.db) + '".'); return; }
    const target = dbInfo(toSlug);
    if (!target) { toast('That database is no longer in the list.'); return; }
    L.dbBusy = true;
    try {
      const out = await api('/api/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: toSlug, items: list }) });
      L.dbs = out.databases || L.dbs;
      renderDatabases();
      L.sel.clear(); L.selTo = ''; hideCtx(); syncChecks(); updateSelBar();
      const parts = (out.results || []).map((r) => r.libraryName + ' (' + r.files + ' file' + (r.files === 1 ? '' : 's') + ')');
      toast('Stored in "' + target.name + '": ' + (parts.join(', ') || (out.totalFiles + ' files')) + '. Switch to it to see the copy.');
    } catch (e) { toast('Could not store the selection: ' + (e.message || e)); }
    finally { L.dbBusy = false; renderDatabases(); }
  }
  async function pullAgainActive() {
    const lib = activeLib(); if (!lib || lib.source !== 'pull') return;
    if (L.dbBusy) return;
    if (L.uploading || L.libs.some(isBusy)) { toast('Wait for the current scan or OCR job to finish before you pull again.'); return; }
    L.dbBusy = true;
    try {
      const out = await api('/api/libraries/' + lib.id + '/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      toast('Pulled again from "' + (out.from ? out.from.name : 'the first database') + '": ' + (out.files || 0) + ' file' + (out.files === 1 ? '' : 's') + '.');
      L.activeWasBusy = false;
      await refreshLibraries();
      await loadActive();
    } catch (e) { toast('Could not pull again: ' + (e.message || e)); }
    finally { L.dbBusy = false; renderDatabases(); }
  }

  /* ---------- highlights and row markup ---------- */
  function tokensFor(q) {
    return (String(q || '').match(/[\p{L}\p{N}_]+/gu) || []).filter((t) => t.length <= 60).slice(0, 12);
  }
  function highlight(text, tokens) {
    const s = String(text == null ? '' : text);
    if (!tokens || !tokens.length) return esc(s);
    let re;
    try { re = new RegExp('(' + tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'giu'); }
    catch (e) { return esc(s); }
    return s.split(re).map((part, i) => (i % 2 ? '<mark>' + esc(part) + '</mark>' : esc(part))).join('');
  }
  function snippetHTML(s) {
    let out = '', open = false, buf = '';
    const flush = () => { if (buf) { out += esc(buf); buf = ''; } };
    for (const ch of String(s || '')) {
      if (ch === '\u0001') { flush(); if (!open) { out += '<mark>'; open = true; } }
      else if (ch === '\u0002') { flush(); if (open) { out += '</mark>'; open = false; } }
      else buf += ch;
    }
    flush();
    if (open) out += '</mark>';
    return out;
  }
  function tagHTML(row) {
    if (row.textChars > 0) return row.textSource === 'ocr' ? '<span class="fc-lib-tag ocr">OCR text</span>' : '<span class="fc-lib-tag ok">Text</span>';
    if (row.textState === 'no_engine') return '<span class="fc-lib-tag bad">OCR tool needed</span>';
    if (row.textState === 'error') return '<span class="fc-lib-tag bad">Text error</span>';
    if (row.textState === 'skipped') return '<span class="fc-lib-tag">Text skipped</span>';
    if (row.textState === 'empty') return '<span class="fc-lib-tag">No text</span>';
    return '';
  }
  function fileRowHTML(row, tokens, showSnippet) {
    const folder = folderOf(row.relPath);
    const loc = [row.libraryName || '', folder].filter(Boolean).join(' / ') || 'In this folder';
    const chip = String(row.ext || row.kind || 'file').toUpperCase().slice(0, 5);
    const snip = showSnippet && row.snippet ? '<div class="fc-lib-snip">' + snippetHTML(row.snippet) + '</div>' : '';
    const hasLib = row.libraryId != null;
    const pick = hasLib ? checkHTML(row.libraryId, 'file', row.relPath, row.name) : '';
    const rowAttrs = hasLib ? ' data-lib-id="' + Number(row.libraryId) + '" data-rel-path="' + esc(row.relPath) + '" data-row-type="file"' : '';
    const selCls = hasLib && isSel(row.libraryId, 'file', row.relPath) ? ' sel' : '';
    return '<div class="fc-lib-row' + selCls + '"' + rowAttrs + '>' + pick +
      '<span class="fc-chip sm" style="--k:' + esc(kindColor(row.kind)) + '" aria-hidden="true">' + esc(chip) + '</span>' +
      '<div class="fc-lib-info">' +
        '<div class="fc-lib-name"><button type="button" data-action="lib-open" data-id="' + row.id + '" title="Open in FileCraft">' + highlight(row.name, tokens) + '</button></div>' +
        '<div class="fc-lib-path">' + highlight(loc, tokens) + '</div>' +
        '<div class="fc-lib-meta"><span>' + esc(kindLabel(row.kind)) + '</span><span>' + fmtBytes(row.size) + '</span><span>' + esc(fmtDate(row.mtimeMs)) + '</span>' + tagHTML(row) + '</div>' +
        snip +
      '</div>' +
      '<div class="fc-lib-rowacts">' +
        '<button class="btn sm" type="button" data-action="lib-open" data-id="' + row.id + '">Open</button>' +
        (row.textChars > 0 ? '<button class="btn sm" type="button" data-action="lib-text" data-id="' + row.id + '">Text</button>' : '') +
      '</div>' +
    '</div>';
  }
  function folderRowHTML(lib, f) {
    const loc = [lib.name, f.relPath].filter(Boolean).join(' / ');
    return '<div class="fc-lib-row fc-lib-folder' + (isSel(lib.id, 'folder', f.relPath) ? ' sel' : '') + '" data-lib-id="' + Number(lib.id) + '" data-rel-path="' + esc(f.relPath) + '" data-row-type="folder">' +
      checkHTML(lib.id, 'folder', f.relPath, f.name) +
      '<span class="fc-chip sm" style="--k:#8a6d1f" aria-hidden="true">DIR</span>' +
      '<div class="fc-lib-info">' +
        '<div class="fc-lib-name"><button type="button" data-action="lib-folder" data-path="' + esc(f.relPath) + '">' + esc(f.name) + '</button></div>' +
        '<div class="fc-lib-path">' + esc(loc) + '</div>' +
        '<div class="fc-lib-meta"><span>Folder</span><span>' + Number(f.fileCount || 0).toLocaleString('en-US') + ' file' + (f.fileCount === 1 ? '' : 's') + '</span><span>' + fmtBytes(f.totalBytes) + '</span></div>' +
      '</div>' +
      '<div class="fc-lib-rowacts"><button class="btn sm" type="button" data-action="lib-folder" data-path="' + esc(f.relPath) + '">Open folder</button></div>' +
    '</div>';
  }

  /* ---------- chrome ---------- */
  function renderHealth() {
    const h = L.health;
    if (!h) return;
    if (h.browser) {
      $('fc-lib-engine').textContent = 'Browser storage (IndexedDB) · Saved in this browser' + (L.serverAvailable ? ' · Local server ready' : '');
      $('fc-lib-ocrhint').textContent = 'Browser mode indexes names, types and plain text. Switch to Local server for OCR and typed folder paths.';
      const sf0 = $('fc-lib-suggest'); if (sf0) sf0.innerHTML = '';
      return;
    }
    const ocr = h.ocr || {};
    const ocrTxt = ocr.available
      ? 'OCR: ' + (ocr.engine === 'tesseract' ? 'Tesseract' : 'Tesseract.js') + ' (' + (ocr.languages || []).join(', ') + ')' + (ocr.pdf ? '' : ' · PDF page OCR needs Poppler')
      : 'OCR: no engine yet';
    $('fc-lib-engine').textContent = (h.backend ? h.backend.label + ' (' + h.backend.sqlite + ')' : 'SQLite') + ' · ' + (h.backend ? h.backend.path : '') + ' · ' + ocrTxt;
    $('fc-lib-ocrhint').textContent = ocr.available
      ? 'OCR is ready. Scanned PDFs also need Poppler (pdftoppm). Text from OCR is searchable and goes into the AI export.'
      : 'No OCR engine yet. Install Tesseract, or run npm install to add tesseract.js. Images are still cataloged by name.';
    const sf = $('fc-lib-suggest');
    sf.innerHTML = '';
    for (const s of (h.suggestions || [])) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.action = 'lib-suggest';
      b.dataset.kind = s.kind; b.dataset.name = s.label; b.dataset.path = s.path;
      b.title = s.path;
      b.textContent = s.label + ': ' + s.path;
      sf.appendChild(b);
    }
    if (!sf.children.length) {
      const p = document.createElement('span'); p.className = 'fc-lib-hint';
      p.textContent = 'No common folder found here. Paste a path above, or drop a folder.';
      sf.appendChild(p);
    }
  }
  function setupKindFilter() {
    const sel = $('fc-lib-kindf');
    if (sel.options.length > 1) return;
    for (const [value, label] of KIND_FILTERS) {
      const o = document.createElement('option'); o.value = value; o.textContent = label; sel.appendChild(o);
    }
  }
  function renderTotals() {
    const files = L.libs.reduce((s, l) => s + (l.fileCount || 0), 0);
    const bytes = L.libs.reduce((s, l) => s + (l.totalBytes || 0), 0);
    $('fc-lib-totals').textContent = L.libs.length + ' source' + (L.libs.length === 1 ? '' : 's') + ' · ' + files.toLocaleString('en-US') + ' files · ' + fmtBytes(bytes);
  }
  function libMetaLine(lib) {
    if (lib.job) {
      const j = lib.job;
      const ph = j.phase === 'ocr' ? 'OCR' : j.phase === 'queued' ? 'Queued' : 'Scanning';
      return { busy: true, text: ph + ' ' + (j.processed || 0) + (j.total ? '/' + j.total : '') };
    }
    if (lib.status === 'error') return { busy: false, bad: true, text: lib.error || 'Last scan failed.' };
    if (lib.status === 'scanning' || lib.status === 'queued' || lib.status === 'ocr') return { busy: true, text: lib.status === 'ocr' ? 'OCR…' : 'Scanning…' };
    if (lib.source === 'pull') return { busy: false, text: 'Pulled from ' + ((lib.pull && lib.pull.originDbName) || 'another database') + ' · ' + Number(lib.fileCount || 0).toLocaleString('en-US') + ' files · ' + fmtBytes(lib.totalBytes) };
    if (lib.source === 'browser') return { busy: false, text: 'Browser folder · ' + Number(lib.fileCount || 0).toLocaleString('en-US') + ' files · ' + fmtBytes(lib.totalBytes) };
    return { busy: false, text: sourceKindLabel(lib.kind) + ' · ' + Number(lib.fileCount || 0).toLocaleString('en-US') + ' files · ' + fmtBytes(lib.totalBytes) };
  }
  function renderSources() {
    const ul = $('fc-lib-sources');
    if (!ul) return;
    const files = L.libs.reduce((s, l) => s + (l.fileCount || 0), 0);
    const bytes = L.libs.reduce((s, l) => s + (l.totalBytes || 0), 0);
    const html = ['<li><button type="button" class="fc-lib-src' + (L.activeId === 0 ? ' on' : '') + '" data-action="lib-select" data-id="0"><b>All sources</b><small>' + L.libs.length + ' sources · ' + files.toLocaleString('en-US') + ' files · ' + fmtBytes(bytes) + '</small></button></li>'];
    for (const lib of L.libs) {
      const m = libMetaLine(lib);
      const cls = (m.busy ? 'fc-lib-busy' : '') + (m.bad ? ' fc-lib-bad' : '');
      html.push('<li><button type="button" class="fc-lib-src' + (L.activeId === lib.id ? ' on' : '') + '" data-action="lib-select" data-id="' + lib.id + '" title="' + esc(lib.rootPath || lib.name) + '"><b>' + esc(lib.name) + '</b><small class="' + cls + '">' + esc(m.text) + '</small></button></li>');
    }
    ul.innerHTML = html.join('');
    renderTotals();
  }
  function updateExportLinks() {
    const base = L.activeId > 0 ? '/api/libraries/' + L.activeId + '/export' : '/api/export';
    const j = $('fc-lib-export'), c = $('fc-lib-export-csv');
    const dbQ = 'db=' + encodeURIComponent(dbSlug());
    if (j) j.href = base + '?format=jsonl&' + dbQ;
    if (c) c.href = base + '?format=csv&' + dbQ;
  }
  function renderSourceBar() {
    const bar = $('fc-lib-srcbar');
    updateExportLinks();
    if (!bar) return;
    const allFiles = L.libs.reduce((s, l) => s + (l.fileCount || 0), 0);
    const allBytes = L.libs.reduce((s, l) => s + (l.totalBytes || 0), 0);
    if (L.activeId === 0) {
      bar.innerHTML = '<div class="fc-lib-srcinfo"><b>All sources</b><small>' + L.libs.length + ' source' + (L.libs.length === 1 ? '' : 's') + ' · ' + allFiles.toLocaleString('en-US') + ' files · ' + fmtBytes(allBytes) + ' · search and storage cover every source</small></div>';
      return;
    }
    const lib = activeLib();
    if (!lib) { bar.innerHTML = '<div class="fc-lib-srcinfo"><b>No source yet</b><small>Scan a folder on the left, or drop a folder into the library.</small></div>'; return; }
    const busy = isBusy(lib);
    const ocrReady = L.health && L.health.ocr && L.health.ocr.available;
    const isPull = lib.source === 'pull';
    const originTxt = lib.pull ? '"' + lib.pull.originDbName + '" / ' + lib.pull.originLibraryName : 'another database';
    const counts = Number(lib.fileCount || 0).toLocaleString('en-US') + ' files · ' + fmtBytes(lib.totalBytes) + (lib.ocrFiles ? ' · ' + lib.ocrFiles + ' with OCR text' : '');
    const sub = isPull
      ? 'Pulled from ' + originTxt + ' · ' + counts + (lib.lastScanAt ? ' · updated ' + fmtDate(lib.lastScanAt) : '')
      : (L.storeMode === 'browser'
        ? (lib.dbFile ? 'In this browser · database file ' + lib.dbFile : 'In this browser · this session only') + ' · ' + counts + (lib.lastScanAt ? ' · scanned ' + fmtDate(lib.lastScanAt) : '')
        : (lib.source === 'upload' ? 'Copied into FileCraft' : lib.rootPath) + ' · ' + sourceKindLabel(lib.kind) + ' · ' + counts + (lib.lastScanAt ? ' · scanned ' + fmtDate(lib.lastScanAt) : ''));
    bar.innerHTML = '<div class="fc-lib-srcinfo"><b>' + esc(lib.name) + '</b><small>' + esc(sub) + '</small>' +
      (isPull ? '<small>Edit the selection in the first database, then press Pull again. Files stay on disk. Removing this copy does not touch the first database.</small>' : '') +
      (lib.status === 'error' && lib.error ? '<small class="fc-lib-bad">Last scan failed: ' + esc(lib.error) + '</small>' : '') + '</div>' +
      '<div class="fc-lib-srcacts">' +
        (isPull
          ? '<button class="btn sm" type="button" data-action="lib-pull-again"' + (busy ? ' disabled' : '') + ' title="Copy the selected files and folders from the first database again">Pull again</button>'
          : '<button class="btn sm" type="button" data-action="lib-rescan"' + (busy ? ' disabled' : '') + '>Rescan</button>') +
        '<button class="btn sm" type="button" data-action="lib-ocr"' + (busy || !ocrReady ? ' disabled' : '') + ' title="' + (ocrReady ? 'Read text from images and scanned PDFs again' : 'No OCR engine is available') + '">OCR text</button>' +
        '<button class="btn sm" type="button" data-action="lib-remove"' + (busy ? ' disabled' : '') + '>Remove</button>' +
      '</div>';
  }
  function renderTabs() {
    document.querySelectorAll('[data-action="lib-tab"]').forEach((b) => {
      const on = b.dataset.ltab === L.tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  function renderCrumbs() {
    const el = $('fc-lib-crumbs');
    if (!el) return;
    if (L.tab !== 'browse' || L.activeId === 0 || !L.crumbs.length) { el.innerHTML = ''; return; }
    const html = [];
    L.crumbs.forEach((c, i) => {
      if (i) html.push('<span>/</span>');
      html.push(i === L.crumbs.length - 1 ? '<span aria-current="page">' + esc(c.name) + '</span>' : '<button type="button" data-action="lib-crumb" data-path="' + esc(c.path) + '">' + esc(c.name) + '</button>');
    });
    el.innerHTML = html.join('');
  }
  function renderProgress() {
    const el = $('fc-lib-progress');
    if (!el) return;
    if (L.upload) {
      const u = L.upload;
      el.hidden = false;
      const label = u.indexing ? 'Copy finished. Indexing and OCR…' : 'Copying ' + u.name + ' · ' + u.done + ' of ' + u.total + ' files · ' + fmtBytes(u.bytesDone) + ' of ' + fmtBytes(u.bytesTotal) + (u.current ? ' · ' + esc(String(u.current).slice(-70)) : '');
      el.innerHTML = '<progress max="' + Math.max(1, u.total) + '" value="' + Math.min(u.done, u.total) + '"></progress><span>' + label + '</span>';
      return;
    }
    const lib = activeLib();
    const job = lib && lib.job;
    if (!lib || !job) { el.hidden = true; el.innerHTML = ''; return; }
    const phase = job.phase === 'ocr' ? 'Reading text with OCR' : job.phase === 'queued' ? 'Waiting for the scanner' : 'Scanning files';
    const total = Number(job.total) || 0;
    const done = Number(job.processed) || 0;
    const pct = total ? Math.round((done / total) * 100) : 0;
    el.hidden = false;
    el.innerHTML = '<progress max="' + Math.max(1, total) + '" value="' + Math.min(done, total) + '"></progress><span><b>' + esc(lib.name) + ':</b> ' + phase + (total ? ' · ' + done + ' of ' + total + ' · ' + pct + '%' : '') + (job.current ? ' · ' + esc(String(job.current).slice(-70)) : '') + '</span>';
  }
  function setMeta(text) { const el = $('fc-lib-searchmeta'); if (el) el.textContent = text || ''; }
  function showEmpty(html) {
    $('fc-lib-body').innerHTML = '<div class="fc-lib-empty">' + html + '</div>';
    $('fc-lib-more').innerHTML = '';
  }
  function showNoSource() {
    setMeta('');
    renderCrumbs();
    if (!L.libs.length) showEmpty('<b>No sources yet.</b> Type a folder path on the left and press <b>Scan folder</b>, or drop a folder in. The folder tree stays the same under its source.');
    else showEmpty('<b>Pick a source</b> on the left to browse its folder tree, or press <b>All sources</b> and type in the search box.');
  }
  function showLoadError(message) {
    setMeta('');
    $('fc-lib-body').innerHTML = '<div class="fc-lib-empty"><b>Could not load this view.</b> ' + esc(message) + ' <button class="btn sm" type="button" data-action="lib-retry">Try again</button></div>';
    $('fc-lib-more').innerHTML = '';
  }

  /* ---------- polling and library list ---------- */
  function schedulePoll() {
    clearTimeout(L.pollTimer);
    L.pollTimer = 0;
    if (!L.open) return;
    if (!L.libs.some(isBusy)) return;
    L.pollTimer = setTimeout(() => { refreshLibraries({ poll: true }); }, 1100);
  }
  async function refreshLibraries(opts) {
    const o = opts || {};
    let data;
    try { data = await api('/api/libraries'); }
    catch (e) { if (o.poll) return; throw e; }
    L.libs = data.libraries || [];
    if (L.activeId === null || (L.activeId > 0 && !L.libs.some((l) => l.id === L.activeId))) {
      L.activeId = L.libs.length ? L.libs[0].id : 0;
      L.needLoad = true;
    }
    renderSources(); renderSourceBar(); renderProgress(); renderTabs();
    if (L.needLoad) {
      L.needLoad = false;
      if (L.activeId === 0) { L.tab = 'search'; renderTabs(); }
      const lib = activeLib();
      L.activeWasBusy = lib ? isBusy(lib) : false;
      if (L.open) await loadActive();
    } else {
      const lib = activeLib();
      const busy = isBusy(lib);
      if (lib && L.activeWasBusy && !busy) {
        L.activeWasBusy = false;
        if (L.open) await loadActive();
      } else if (lib) {
        L.activeWasBusy = busy;
      }
    }
    schedulePoll();
  }
  async function selectLibrary(id) {
    L.activeId = id;
    L.path = '';
    L.tab = id === 0 ? 'search' : 'browse';
    renderSources(); renderSourceBar(); renderTabs();
    $('fc-lib-crumbs').innerHTML = '';
    const lib = activeLib();
    L.activeWasBusy = lib ? isBusy(lib) : false;
    await loadActive();
    schedulePoll();
  }
  async function loadActive() {
    if (!L.open) return;
    if (L.tab === 'browse') {
      if (L.activeId > 0) return loadBrowse(L.path, true);
      return showNoSource();
    }
    if (L.tab === 'search') return loadSearch(true);
    if (L.tab === 'storage') return loadStorage();
  }
  function setTab(tab, load) {
    if (tab === 'browse' && L.activeId === 0 && L.libs.length) {
      L.activeId = L.libs[0].id; L.path = '';
      renderSources(); renderSourceBar();
    }
    L.tab = tab;
    renderTabs(); renderCrumbs();
    if (!load) return;
    if (tab === 'browse') { if (L.activeId > 0) loadBrowse(L.path, true); else showNoSource(); }
    else if (tab === 'search') loadSearch(true);
    else loadStorage();
  }

  /* ---------- browse ---------- */
  async function loadBrowse(path, reset) {
    const lib = activeLib();
    if (!lib) { showNoSource(); return; }
    const token = ++L.loadToken;
    const offset = reset ? 0 : L.browseFiles.length;
    const target = reset ? String(path || '') : L.path;
    if (reset) { L.path = target; L.loading = true; }
    const params = new URLSearchParams();
    params.set('path', target); params.set('limit', String(BROWSE_LIMIT)); params.set('offset', String(offset));
    try {
      const data = await api('/api/libraries/' + lib.id + '/browse?' + params.toString());
      if (token !== L.loadToken) return;
      L.crumbs = data.crumbs || [];
      L.folders = data.folders || [];
      L.totalFiles = data.totalFiles || 0;
      L.browseFiles = reset ? (data.files || []) : L.browseFiles.concat(data.files || []);
      L.path = data.path || '';
      renderCrumbs(); renderBrowse();
    } catch (e) {
      if (token !== L.loadToken) return;
      const cur = activeLib();
      if (cur && isBusy(cur)) { setMeta(''); showEmpty('<b>Scanning ' + esc(cur.name) + '…</b> Folders and files show here when the scan finishes.'); return; }
      showLoadError(e.message || String(e));
    } finally {
      if (token === L.loadToken) L.loading = false;
    }
  }
  function renderBrowse() {
    setMeta(L.browseFiles.length + ' of ' + L.totalFiles + ' file' + (L.totalFiles === 1 ? '' : 's') + ' shown · ' + L.folders.length + ' folder' + (L.folders.length === 1 ? '' : 's'));
    const lib = activeLib();
    if (!lib) { showNoSource(); return; }
    const html = [];
    for (const f of L.folders) html.push(folderRowHTML(lib, f));
    for (const r of L.browseFiles) html.push(fileRowHTML(r, [], false));
    $('fc-lib-body').innerHTML = html.length ? html.join('') : '<div class="fc-lib-empty">This folder is empty.</div>';
    $('fc-lib-more').innerHTML = L.browseFiles.length < L.totalFiles
      ? '<button class="btn sm" type="button" data-action="lib-browse-more">Load more files (' + (L.totalFiles - L.browseFiles.length) + ' left)</button>'
      : '';
  }

  /* ---------- search ---------- */
  async function loadSearch(reset) {
    const token = ++L.loadToken;
    const offset = reset ? 0 : L.rows.length;
    const params = new URLSearchParams();
    params.set('q', L.q); params.set('mode', L.mode); params.set('sort', L.sort); params.set('limit', String(SEARCH_LIMIT)); params.set('offset', String(offset));
    if (L.kind) params.set('kind', L.kind);
    if (L.activeId > 0) params.set('library', String(L.activeId));
    if (reset) { L.loading = true; renderCrumbs(); setMeta('Searching…'); }
    try {
      const data = await api('/api/search?' + params.toString());
      if (token !== L.loadToken) return;
      L.rows = reset ? (data.rows || []) : L.rows.concat(data.rows || []);
      L.total = data.total || 0;
      L.tookMs = data.tookMs || 0;
      L.searchFts = Boolean(data.fts);
      renderSearch();
    } catch (e) {
      if (token !== L.loadToken) return;
      showLoadError(e.message || String(e));
    } finally {
      if (token === L.loadToken) L.loading = false;
    }
  }
  function renderSearch() {
    const scope = activeLib() ? activeLib().name : 'all sources';
    if (L.q) setMeta(L.total.toLocaleString('en-US') + ' match' + (L.total === 1 ? '' : 'es') + ' in ' + scope + ' · ' + L.tookMs + ' ms');
    else setMeta(L.total.toLocaleString('en-US') + ' file' + (L.total === 1 ? '' : 's') + ' in ' + scope + ' · ' + L.tookMs + ' ms');
    const tokens = L.q ? tokensFor(L.q) : [];
    const html = L.rows.map((r) => fileRowHTML(r, tokens, true));
    if (!html.length) {
      if (!L.libs.length) { showEmpty('<b>No sources yet.</b> Add a folder on the left, then search its names and text here.'); return; }
      if (L.q) showEmpty('No files match <b>' + esc(L.q) + '</b> in ' + esc(scope) + '. Try fewer words, All words, or another source.');
      else showEmpty('This source has no files yet. Scan it again, or add another source.');
    } else {
      $('fc-lib-body').innerHTML = html.join('');
    }
    $('fc-lib-more').innerHTML = L.rows.length < L.total
      ? '<button class="btn sm" type="button" data-action="lib-search-more">Load more results (' + (L.total - L.rows.length).toLocaleString('en-US') + ' left)</button>'
      : '';
  }

  /* ---------- storage ---------- */
  async function loadStorage() {
    const token = ++L.loadToken;
    setMeta('Checking sizes…');
    try {
      const data = await api(L.activeId > 0 ? ('/api/libraries/' + L.activeId + '/storage') : '/api/storage');
      if (token !== L.loadToken) return;
      L.storage = data;
      renderStorage();
    } catch (e) {
      if (token !== L.loadToken) return;
      showLoadError(e.message || String(e));
    }
  }
  function renderStorage() {
    const s = L.storage;
    if (!s) return;
    const d = s.duplicates || { groups: 0, extraFiles: 0, wastedBytes: 0, list: [] };
    setMeta(Number(s.totals.files).toLocaleString('en-US') + ' files · ' + fmtBytes(s.totals.bytes));
    const html = [];
    html.push('<div class="fc-lib-stats">' +
      '<div class="fc-lib-stat"><b>' + fmtBytes(s.totals.bytes) + '</b><small>' + Number(s.totals.files).toLocaleString('en-US') + ' files in ' + (activeLib() ? esc(activeLib().name) : 'all sources') + '</small></div>' +
      '<div class="fc-lib-stat"><b>' + Number(s.totals.textFiles).toLocaleString('en-US') + '</b><small>files with searchable text or OCR text</small></div>' +
      '<div class="fc-lib-stat"><b>' + fmtBytes(d.wastedBytes) + '</b><small>' + d.groups + ' duplicate group' + (d.groups === 1 ? '' : 's') + ' · ' + d.extraFiles + ' extra cop' + (d.extraFiles === 1 ? 'y' : 'ies') + '</small></div>' +
      '</div>');
    html.push('<div class="fc-lib-h">Largest files</div>');
    if (s.largest && s.largest.length) {
      for (const r of s.largest) html.push(fileRowHTML(r, [], false));
    } else html.push('<div class="fc-lib-empty">No files yet.</div>');
    html.push('<div class="fc-lib-h">Exact duplicate files</div>');
    if (d.list && d.list.length) {
      for (const g of d.list) {
        const files = g.files.map((r) => fileRowHTML(r, [], false)).join('');
        html.push('<div class="fc-lib-dup"><div><span><b>' + g.copies + ' copies</b> · ' + fmtBytes(g.size) + ' each · <b>' + fmtBytes(g.wasted) + '</b> can be saved</span><code>' + esc(String(g.sha256 || '').slice(0, 16)) + '…</code></div>' + files +
          (g.copies > g.files.length ? '<p class="fc-lib-hint">Showing the first ' + g.files.length + ' of ' + g.copies + ' copies.</p>' : '') + '</div>');
      }
    } else {
      html.push('<div class="fc-lib-empty">No exact duplicates found. FileCraft compares SHA-256 hashes of files that are the same size.</div>');
    }
    $('fc-lib-body').innerHTML = html.join('');
    $('fc-lib-more').innerHTML = '';
  }

  /* ---------- file actions ---------- */
  async function openRow(id) {
    try {
      toast('Opening in FileCraft…');
      const meta = await api('/api/files/' + id);
      let bytes;
      if (L.storeMode === 'browser') {
        bytes = await window.FileCraftBrowser.readFile(id, dbSlug());
      } else {
        const res = await fetch(withDb('/api/files/' + id + '/raw'));
        if (!res.ok) throw new Error('The file is no longer on disk. Scan the source again.');
        bytes = new Uint8Array(await res.arrayBuffer());
      }
      window.dispatchEvent(new CustomEvent('fc-open-file', { detail: { name: meta.name, bytes, type: meta.mime, lastModified: meta.mtimeMs } }));
    } catch (e) { toast('Could not open the file: ' + (e.message || e)); }
  }
  async function openText(id) {
    try {
      const d = await api('/api/files/' + id + '/text');
      L.textFile = d;
      const src = d.textChars > 0 ? (d.textSource === 'ocr' ? 'OCR text' : d.textSource === 'pdf' ? 'PDF text' : d.textSource === 'document' ? 'Document text' : 'Text file') : (d.textState === 'no_engine' ? 'OCR tool needed' : 'No text yet');
      $('fc-lib-texttitle').textContent = d.name;
      $('fc-lib-textsub').textContent = (d.libraryName ? d.libraryName + ' / ' : '') + d.relPath + ' · ' + src + ' · ' + Number(d.textChars || 0).toLocaleString('en-US') + ' characters' + (d.note ? ' · ' + d.note : '');
      $('fc-lib-textpre').textContent = d.text || (d.note || 'No text yet. If this is an image or a scanned PDF, install an OCR engine and press Rescan.');
      const blob = new Blob([d.text || ''], { type: 'text/plain;charset=utf-8' });
      if (L.textUrl) { try { URL.revokeObjectURL(L.textUrl); } catch (e) { /* ignore */ } }
      L.textUrl = URL.createObjectURL(blob);
      const a = $('fc-lib-textdl');
      a.href = L.textUrl;
      a.download = String(d.name || 'text').replace(/\.[^.]+$/, '') + '.txt';
      $('fc-lib-textmodal').hidden = false;
    } catch (e) { toast('Could not read the text: ' + (e.message || e)); }
  }
  function closeText() { const m = $('fc-lib-textmodal'); if (m) m.hidden = true; }
  function copyText() {
    const t = (L.textFile && L.textFile.text) || '';
    if (!t) { toast('There is no text to copy.'); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(() => toast('Copied the text.')).catch(() => toast('Copy failed. Open the .txt download instead.'));
    else toast('Copy is not available here. Use Download .txt.');
  }
  /* ---------- source actions ---------- */
  async function addScanSource() {
    if (L.storeMode === 'browser') { addBrowserFolder(); return; }
    const err = $('fc-lib-add-err');
    err.textContent = '';
    if (L.uploading) { err.textContent = 'Wait for the current folder copy to finish.'; return; }
    const pathVal = $('fc-lib-path').value.trim();
    if (!pathVal) { err.textContent = 'Type a folder path, use a shortcut below, or drop a folder in.'; return; }
    const name = $('fc-lib-name').value.trim() || pathBase(pathVal);
    const kind = $('fc-lib-kind').value;
    const ocr = $('fc-lib-ocr').checked;
    const btn = $('fc-lib-scan');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const out = await api('/api/libraries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, kind, path: pathVal, ocr }) });
      const lib = out.library;
      $('fc-lib-path').value = ''; $('fc-lib-name').value = ''; L.autoName = '';
      toast('Scanning ' + lib.name + '…');
      L.activeId = lib.id; L.needLoad = false;
      await refreshLibraries();
      await selectLibrary(lib.id);
    } catch (e) {
      err.textContent = e.message || String(e);
    } finally { btn.disabled = false; }
  }
  async function rescanActive(force) {
    const lib = activeLib(); if (!lib) return;
    try {
      await api('/api/libraries/' + lib.id + '/rescan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force: Boolean(force) }) });
      L.activeWasBusy = true;
      toast('Scanning ' + lib.name + '…');
      await refreshLibraries();
    } catch (e) { toast('Could not scan the source: ' + (e.message || e)); }
  }
  async function ocrActive() {
    const lib = activeLib(); if (!lib) return;
    try {
      await api('/api/libraries/' + lib.id + '/ocr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      L.activeWasBusy = true;
      toast('Reading text with OCR in ' + lib.name + '…');
      await refreshLibraries();
    } catch (e) { toast('Could not start OCR: ' + (e.message || e)); }
  }
  async function removeActive() {
    const lib = activeLib(); if (!lib) return;
    const msg = L.storeMode === 'browser'
      ? 'Remove "' + lib.name + '" from this browser database? The folder and its database file stay where they are.'
      : (lib.source === 'upload'
        ? 'Remove "' + lib.name + '" and delete its copied files inside FileCraft? Your original folder is not touched.'
        : 'Remove "' + lib.name + '" from the library? Files in ' + lib.rootPath + ' stay where they are.');
    if (!window.confirm(msg)) return;
    try {
      await api('/api/libraries/' + lib.id, { method: 'DELETE' });
      toast('Removed ' + lib.name + '.');
      L.activeId = null;
      resetSelection();
      await refreshLibraries();
      if (L.activeId === null) L.activeId = L.libs.length ? L.libs[0].id : 0;
      await selectLibrary(L.activeId);
    } catch (e) { toast('Could not remove the source: ' + (e.message || e)); }
  }

  /* ---------- copy a dropped folder into the library ---------- */
  function readAllEntries(reader) {
    return new Promise((resolve) => {
      const all = [];
      const step = () => {
        reader.readEntries((batch) => {
          if (!batch || !batch.length) { resolve(all); return; }
          for (const b of batch) all.push(b);
          step();
        }, () => resolve(all));
      };
      step();
    });
  }
  function entryFile(entry) {
    return new Promise((resolve, reject) => entry.file(resolve, reject));
  }
  async function walkEntry(entry, prefix, out) {
    if (entry.isFile) {
      const file = await entryFile(entry);
      out.files.push({ file, rel: prefix + entry.name });
    } else if (entry.isDirectory) {
      const dir = prefix + entry.name;
      out.dirs.push(dir);
      const kids = await readAllEntries(entry.createReader());
      for (const k of kids) await walkEntry(k, dir + '/', out);
    }
  }
  async function handleDrop(e) {
    if (!L.open) return;
    const dt = e.dataTransfer;
    if (!dt) return;
    const items = dt.items ? Array.from(dt.items) : [];
    const roots = [];
    for (const it of items) {
      if (it.kind && it.kind !== 'file') continue;
      let en = null;
      try { en = it.webkitGetAsEntry ? it.webkitGetAsEntry() : null; } catch (err) { en = null; }
      if (en) roots.push(en);
    }
    if (!roots.length) {
      const files = Array.from(dt.files || []);
      if (files.length) await uploadFromFileList(files);
      return;
    }
    const entries = { files: [], dirs: [] };
    let sourceName = 'Dropped folder';
    try {
      if (roots.length === 1 && roots[0].isDirectory) {
        sourceName = roots[0].name;
        const kids = await readAllEntries(roots[0].createReader());
        for (const k of kids) await walkEntry(k, '', entries);
      } else {
        if (roots.length === 1 && roots[0].isFile) sourceName = roots[0].name;
        for (const r of roots) await walkEntry(r, '', entries);
      }
    } catch (err) {
      $('fc-lib-add-err').textContent = 'Could not read the dropped folder: ' + (err.message || err);
      return;
    }
    await uploadEntries(sourceName, entries);
  }
  async function uploadFromFileList(files) {
    if (!files.length) return;
    const first = files[0].webkitRelativePath || '';
    const root = first ? first.split('/')[0] : '';
    const entries = { files: [], dirs: [] };
    for (const f of files) {
      let rel = f.webkitRelativePath || f.name;
      if (root && rel.indexOf(root + '/') === 0) rel = rel.slice(root.length + 1);
      entries.files.push({ file: f, rel });
    }
    await uploadEntries(root || pathBase($('fc-lib-path').value) || 'Chosen folder', entries);
  }
  async function uploadEntries(sourceName, entries) {
    if (L.storeMode === 'browser') { await addBrowserFromEntries(sourceName, entries); return; }
    if (L.uploading) { toast('Wait for the current folder copy to finish.'); return; }
    const err = $('fc-lib-add-err');
    err.textContent = '';
    if (!entries.files.length && !entries.dirs.length) { toast('That folder has no files.'); return; }
    const typed = $('fc-lib-name').value.trim();
    const name = typed || sourceName || 'Dropped folder';
    const kindSel = $('fc-lib-kind').value;
    const kind = kindSel === 'folder' ? 'drop' : kindSel;
    const ocr = $('fc-lib-ocr').checked;
    const total = entries.files.length;
    const bytesTotal = entries.files.reduce((s, x) => s + (x.file.size || 0), 0);
    L.uploading = true;
    L.upload = { done: 0, total, bytesDone: 0, bytesTotal, name, indexing: false, current: '' };
    renderProgress();
    try {
      const created = await api('/api/libraries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, upload: true, kind, ocr }) });
      const lib = created.library;
      L.libs.push(lib);
      L.activeId = lib.id; L.tab = 'browse'; L.path = ''; L.q = ''; L.rows = []; L.browseFiles = []; L.crumbs = []; L.folders = []; L.totalFiles = 0;
      L.activeWasBusy = true;
      $('fc-lib-q').value = ''; $('fc-lib-name').value = ''; $('fc-lib-path').value = '';
      renderSources(); renderSourceBar(); renderTabs(); renderProgress();
      showEmpty('Copying <b>' + esc(name) + '</b>…');

      let failed = 0, lastErr = '', next = 0;
      const worker = async () => {
        for (;;) {
          const i = next++;
          if (i >= entries.files.length) return;
          const ent = entries.files[i];
          try {
            const res = await fetch(withDb('/api/libraries/' + lib.id + '/files?path=' + encodeURIComponent(ent.rel)), {
              method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'x-fc-mtime': String(ent.file.lastModified || Date.now()) }, body: ent.file,
            });
            if (!res.ok) {
              let msg = 'Copy failed (' + res.status + ')';
              try { const j = await res.json(); if (j.error) msg = j.error; } catch (e2) { /* use default */ }
              throw new Error(msg);
            }
          } catch (e) { failed++; lastErr = e.message || String(e); }
          L.upload.done++; L.upload.bytesDone += ent.file.size || 0; L.upload.current = ent.rel;
          renderProgress();
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, Math.max(1, entries.files.length)) }, worker));

      // Keep empty folders too.
      const prefixes = new Set();
      for (const f of entries.files) {
        let p = f.rel;
        while (p.includes('/')) { p = p.slice(0, p.lastIndexOf('/')); prefixes.add(p); }
      }
      for (const d of entries.dirs) {
        if (prefixes.has(d)) continue;
        let hasChild = false;
        for (const p of prefixes) { if (p === d || p.indexOf(d + '/') === 0) { hasChild = true; break; } }
        if (hasChild) continue;
        try { await api('/api/libraries/' + lib.id + '/folders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: d }) }); } catch (e) { /* skip an unnamed folder */ }
      }

      L.upload.indexing = true; renderProgress();
      await api('/api/libraries/' + lib.id + '/finish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      L.upload = null; L.uploading = false; renderProgress();
      if (failed) {
        err.textContent = 'Copied ' + (total - failed) + ' of ' + total + ' files. ' + failed + ' failed. ' + lastErr;
        toast('Some files did not copy: ' + failed + ' failed.');
      } else {
        toast('Copied ' + total + ' file' + (total === 1 ? '' : 's') + ' into ' + name + '. Indexing now…');
      }
      await refreshLibraries();
    } catch (e) {
      L.upload = null; L.uploading = false; renderProgress();
      err.textContent = e.message || String(e);
      toast('Could not copy the folder: ' + (e.message || e));
    }
  }

  /* ---------- open and close the page ---------- */
  function showExports(on) {
    $('fc-lib-export').hidden = !on;
    $('fc-lib-export-csv').hidden = !on;
  }
  function dbInfo(slug) { return L.dbs.find((d) => d.slug === slug) || null; }
  function rememberDb(slug) {
    L.db = slug || (L.storeMode === 'browser' ? '' : 'default');
    try { if (window.localStorage) localStorage.setItem(modeDbKey(), L.db); } catch (e) { /* browser memory off */ }
  }
  function renderDatabases() {
    const sel = $('fc-lib-db');
    const cur = dbInfo(L.db);
    const isBrowser = L.storeMode === 'browser';
    if (sel) {
      sel.innerHTML = L.dbs.map((d) => '<option value="' + esc(d.slug) + '">' + esc(d.name) + (isBrowser && d.isDefault ? ' (default)' : '') + '</option>').join('');
      sel.value = cur ? L.db : ((L.dbs.find((d) => d.isDefault) || L.dbs[0] || {}).slug || '');
    }
    const rm = document.querySelector('[data-action="lib-db-remove"]');
    if (rm) rm.disabled = isBrowser ? Boolean(cur && cur.isDefault) : L.db === 'default';
    const rn = document.querySelector('[data-action="lib-db-rename"]');
    if (rn) rn.disabled = isBrowser ? !cur : (L.db === 'default' || !cur);
    const df = document.querySelector('[data-action="lib-db-default"]');
    if (df) df.disabled = !cur || Boolean(cur && cur.isDefault);
    const hint = $('fc-lib-db-hint');
    if (hint) hint.textContent = cur ? (isBrowser
      ? ('Using "' + cur.name + '". Saved in this browser' + (cur.isDefault ? ' as the default' : '') + '. Database files are written inside each folder you add.')
      : ('Using "' + cur.name + '". This browser keeps using it until you change or remove it. Database file: ' + cur.path)) : '';
    updateSelBar();
  }
  async function loadDatabases() {
    const data = await api('/api/databases');
    L.dbs = data.databases || [];
    if (!dbInfo(L.db)) {
      const def = L.dbs.find((d) => d.isDefault) || L.dbs[0];
      rememberDb(def ? def.slug : (L.storeMode === 'browser' ? '' : 'default'));
    }
    renderDatabases();
  }
  async function refreshAfterDbChange() {
    L.health = await api('/api/health');
    if (L.storeMode === 'browser' && L.health.database && L.health.database.slug && L.health.database.slug !== L.db) rememberDb(L.health.database.slug);
    L.booted = true;
    L.bootedMode = L.storeMode;
    $('fc-lib-offline').hidden = true;
    $('fc-lib-wrap').hidden = false;
    showExports(true);
    applyModeUI();
    renderHealth(); setupKindFilter();
    L.libs = []; L.activeId = null; L.path = ''; L.crumbs = [];
    resetSelection();
    closeText();
    await refreshLibraries();
  }
  function dbSwitchBlocked() {
    if (L.uploading) return 'Wait for the folder copy to finish before you change the database.';
    if (L.libs.some(isBusy)) return 'Wait for the scan or OCR job to finish before you change the database.';
    return '';
  }
  async function switchDatabase(slug) {
    if (L.dbBusy || !slug || slug === L.db) { renderDatabases(); return; }
    const blocked = dbSwitchBlocked();
    if (blocked) { toast(blocked); renderDatabases(); return; }
    const old = L.db;
    L.dbBusy = true;
    rememberDb(slug);
    try {
      await refreshAfterDbChange();
      await loadDatabases();
      toast('Using database "' + ((dbInfo(slug) || {}).name || slug) + '".');
    } catch (e) {
      rememberDb(old);
      try { await refreshAfterDbChange(); await loadDatabases(); } catch (e2) { /* ignore */ }
      toast('Could not change database: ' + (e.message || e));
    } finally { L.dbBusy = false; }
  }
  async function createDatabase() {
    const inp = $('fc-lib-db-name');
    const err = $('fc-lib-db-err');
    const name = inp ? inp.value.trim() : '';
    if (err) err.textContent = '';
    if (!name) { if (err) err.textContent = 'Type a name for the new database.'; if (inp) inp.focus(); return; }
    if (L.dbBusy) return;
    const blocked = dbSwitchBlocked();
    if (blocked) { if (err) err.textContent = blocked; return; }
    L.dbBusy = true;
    try {
      const out = await api('/api/databases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      rememberDb(out.database.slug);
      if (inp) inp.value = '';
      await refreshAfterDbChange();
      await loadDatabases();
      toast('Saved and using database "' + out.database.name + '".');
    } catch (e) {
      if (err) err.textContent = e.message || String(e);
      toast('Could not make database: ' + (e.message || e));
    } finally { L.dbBusy = false; }
  }
  async function renameDatabase() {
    const err = $('fc-lib-db-err');
    if (err) err.textContent = '';
    const cur = dbInfo(L.db);
    if (!cur || cur.slug === 'default') { if (err) err.textContent = 'The default database cannot be renamed.'; return; }
    if (L.dbBusy) return;
    const input = window.prompt('New name for database "' + cur.name + '":', cur.name);
    if (input == null) return;
    const name = String(input).trim();
    if (!name) { if (err) err.textContent = 'Type a name for the database.'; return; }
    if (name === cur.name) return;
    L.dbBusy = true;
    try {
      const out = await api('/api/databases/' + encodeURIComponent(cur.slug), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      L.dbs = out.databases || L.dbs;
      if (L.health && out.database) { L.health.database = { slug: out.database.slug, name: out.database.name, path: out.database.path }; L.health.databases = L.dbs; }
      renderDatabases();
      toast('Renamed database to "' + ((dbInfo(L.db) || {}).name || name) + '".');
    } catch (e) {
      if (err) err.textContent = e.message || String(e);
      toast('Could not rename database: ' + (e.message || e));
    } finally { L.dbBusy = false; renderDatabases(); }
  }
  async function removeDatabase() {
    const err = $('fc-lib-db-err');
    if (err) err.textContent = '';
    const cur = dbInfo(L.db);
    if (!cur || cur.slug === 'default') { if (err) err.textContent = 'The default database cannot be removed.'; return; }
    if (L.dbBusy) return;
    const blocked = dbSwitchBlocked();
    if (blocked) { if (err) err.textContent = blocked; return; }
    const qmsg = L.storeMode === 'browser'
      ? 'Remove database "' + cur.name + '" from this browser? Folder files and database files on disk stay.'
      : 'Remove database "' + cur.name + '" and all its sources? Copied dropped folders in it are deleted. Files scanned on disk stay.';
    if (!window.confirm(qmsg)) return;
    L.dbBusy = true;
    try {
      const out = await api('/api/databases/' + encodeURIComponent(cur.slug), { method: 'DELETE' });
      rememberDb(out.current.slug);
      await refreshAfterDbChange();
      await loadDatabases();
      toast('Removed database "' + cur.name + '". Now using "' + out.current.name + '".');
    } catch (e) {
      if (err) err.textContent = e.message || String(e);
      toast('Could not remove database: ' + (e.message || e));
    } finally { L.dbBusy = false; }
  }
  async function checkServerAvailable() {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (res.status === 409) return true;
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || ct.indexOf('application/json') < 0) return false;
      const j = await res.json();
      return Boolean(j && j.ok && j.app === 'filecraft' && !j.browser);
    } catch (e) { return false; }
  }
  function applyModeUI() {
    const browser = L.storeMode === 'browser';
    document.querySelectorAll('.fc-lib-browser-only').forEach((el) => { el.hidden = !browser; });
    document.querySelectorAll('.fc-lib-server-only').forEach((el) => { el.hidden = browser; });
    const add = $('fc-lib-browser-add'); if (add) add.hidden = !browser;
    document.querySelectorAll('[data-action="lib-mode"]').forEach((b) => {
      const on = b.dataset.mode === L.storeMode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const srv = $('fc-lib-mode-server'); if (srv) srv.hidden = !L.serverAvailable;
    const ex = $('fc-lib-dbs-explain');
    if (ex) ex.textContent = browser
      ? 'This browser has its own built-in database with a unique name (' + (window.FileCraftBrowser ? window.FileCraftBrowser.tag() : 'this browser') + '). Save it, clear it, or set it as the default. Add a folder to make a database file inside that folder and index its files.'
      : 'Default is for everything. Make a named database, then select files or folders in one database and store them in a 2nd or 3rd. Each copy pulls from the first database; press Pull again on the copy after a rescan. Each database keeps its own sources.';
    const drop = $('fc-lib-dropzone');
    if (drop) drop.innerHTML = browser ? 'Drop a folder here to index it in this browser.<br>Add folder saves a database file inside it.' : 'Drop a folder here to copy it in.<br>The folder tree stays the same.';
    const scan = $('fc-lib-scan'); if (scan) scan.textContent = browser ? 'Add folder' : 'Scan folder';
    const bh = $('fc-lib-browser-hint');
    if (bh && window.FileCraftBrowser) bh.textContent = browser ? ('This browser: ' + window.FileCraftBrowser.tag() + (window.showDirectoryPicker ? '. Pick a folder to make a database file inside it.' : '. This browser cannot pick a folder for writing. Drop or choose a folder to index it for this session.')) : '';
  }
  async function switchMode(next) {
    const mode = next === 'server' ? 'server' : 'browser';
    if (mode === L.storeMode || L.dbBusy || L.uploading) return;
    if (mode === 'server' && !L.serverAvailable) { toast('The local server is not running. Start it, then try Local server again.'); return; }
    L.storeMode = mode;
    try { localStorage.setItem('fc-lib-mode', mode); } catch (e) { /* browser memory off */ }
    L.booted = false; L.bootedMode = ''; L.health = null; L.libs = []; L.activeId = null; L.dbs = []; L.path = ''; L.crumbs = []; L.folders = []; L.browseFiles = []; L.rows = []; L.storage = null;
    resetSelection(); closeText();
    let saved = '';
    try { saved = localStorage.getItem(modeDbKey()) || ''; } catch (e) { saved = ''; }
    L.db = saved || (mode === 'browser' ? '' : 'default');
    applyModeUI();
    await openLibrary();
  }
  async function addBrowserFolder() {
    const err = $('fc-lib-add-err'); err.textContent = '';
    if (L.uploading) { toast('Wait for the current folder scan to finish.'); return; }
    if (L.storeMode !== 'browser' || !window.FileCraftBrowser) return;
    if (window.showDirectoryPicker) {
      let handle;
      try { handle = await window.showDirectoryPicker({ id: 'filecraft-library', mode: 'readwrite' }); }
      catch (e) { if (e && e.name === 'AbortError') return; err.textContent = 'Could not open the folder: ' + (e.message || e); return; }
      L.uploading = true;
      err.textContent = 'Reading folder "' + handle.name + '" and making its database file…';
      try {
        const lib = await window.FileCraftBrowser.addFolderFromHandle(handle, dbSlug());
        err.textContent = '';
        toast('Added "' + lib.name + '"' + (lib.dbFile ? ' · database file ' + lib.dbFile : '') + '.');
        L.activeId = lib.id; L.needLoad = false;
        await refreshLibraries();
        await selectLibrary(lib.id);
      } catch (e) { err.textContent = e.message || String(e); toast('Could not add the folder: ' + (e.message || e)); }
      finally { L.uploading = false; renderProgress(); }
      return;
    }
    const pick = $('fc-lib-folder'); if (pick) pick.click();
  }
  async function addBrowserFromEntries(sourceName, entries) {
    const err = $('fc-lib-add-err'); err.textContent = '';
    if (L.uploading) { toast('Wait for the current folder scan to finish.'); return; }
    if (!window.FileCraftBrowser) { err.textContent = 'This browser cannot store the library.'; return; }
    const typed = $('fc-lib-name') ? $('fc-lib-name').value.trim() : '';
    const name = typed || sourceName || 'Chosen folder';
    L.uploading = true;
    err.textContent = 'Reading folder "' + name + '" in this browser…';
    try {
      const lib = await window.FileCraftBrowser.addFolderFromFiles(name, entries, dbSlug());
      if ($('fc-lib-name')) $('fc-lib-name').value = '';
      err.textContent = '';
      toast('Added "' + lib.name + '" to this browser database (' + lib.fileCount + ' files).' + (lib.dbFile ? '' : ' No database file was written into the folder in this mode.'));
      L.activeId = lib.id; L.needLoad = false;
      await refreshLibraries();
      await selectLibrary(lib.id);
    } catch (e) { err.textContent = e.message || String(e); toast('Could not add the folder: ' + (e.message || e)); }
    finally { L.uploading = false; renderProgress(); }
  }
  async function saveBrowserDb() {
    if (L.storeMode !== 'browser' || L.dbBusy) return;
    const cur = dbInfo(L.db); if (!cur) return;
    L.dbBusy = true;
    try {
      const out = await window.FileCraftBrowser.saveAll(L.db);
      L.health = await api('/api/health');
      renderDatabases();
      toast('Saved "' + cur.name + '" in this browser' + (out.folderFiles ? ' and updated ' + out.folderFiles + ' database file' + (out.folderFiles === 1 ? '' : 's') + ' inside added folders.' : '.'));
    } catch (e) { toast('Could not save: ' + (e.message || e)); }
    finally { L.dbBusy = false; renderDatabases(); }
  }
  async function clearBrowserDb() {
    if (L.storeMode !== 'browser' || L.dbBusy) return;
    const cur = dbInfo(L.db); if (!cur) return;
    if (!window.confirm('Clear all sources and files from database "' + cur.name + '" in this browser? The folder and its database file stay on disk.')) return;
    L.dbBusy = true;
    try {
      await window.FileCraftBrowser.clearData(L.db);
      await refreshAfterDbChange();
      await loadDatabases();
      toast('Cleared "' + cur.name + '".');
    } catch (e) { toast('Could not clear the database: ' + (e.message || e)); }
    finally { L.dbBusy = false; renderDatabases(); }
  }
  async function setDefaultDb() {
    if (L.storeMode !== 'browser' || L.dbBusy) return;
    const cur = dbInfo(L.db); if (!cur) return;
    L.dbBusy = true;
    try {
      await window.FileCraftBrowser.setDefault(L.db);
      await loadDatabases();
      toast('"' + cur.name + '" is now the default in this browser.');
    } catch (e) { toast('Could not set the default: ' + (e.message || e)); }
    finally { L.dbBusy = false; renderDatabases(); }
  }
  async function exportBrowser(format) {
    try {
      const out = await window.FileCraftBrowser.exportFile(format, L.activeId > 0 ? L.activeId : null, dbSlug());
      const blob = new Blob([out.text], { type: out.type });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = out.filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 2000);
    } catch (e) { toast('Could not export: ' + (e.message || e)); }
  }
  async function openLibrary() {
    L.open = true;
    if (L.booting) return;
    if (L.booted && L.health && L.bootedMode === L.storeMode) { try { await loadDatabases(); await refreshLibraries(); } catch (e) { /* ignore */ } return; }
    L.booting = true;
    try {
      L.serverAvailable = await checkServerAvailable();
      applyModeUI();
      if (L.storeMode === 'browser') {
        if (!window.FileCraftBrowser) throw new Error('This browser cannot store the library.');
        const h = await api('/api/health');
        L.health = h;
        if (h.database && h.database.slug) rememberDb(h.database.slug);
        L.booted = true; L.bootedMode = L.storeMode;
        $('fc-lib-offline').hidden = true;
        $('fc-lib-wrap').hidden = false;
        showExports(true);
        await loadDatabases();
        renderHealth(); setupKindFilter();
        L.libs = []; L.activeId = null; L.path = ''; L.crumbs = [];
        await refreshLibraries();
        return;
      }
      let h;
      try { h = await api('/api/health'); }
      catch (e) {
        if (L.db && L.db !== 'default') { rememberDb('default'); h = await api('/api/health'); }
        else throw e;
      }
      L.health = h;
      L.booted = true; L.bootedMode = L.storeMode;
      $('fc-lib-offline').hidden = true;
      $('fc-lib-wrap').hidden = false;
      showExports(true);
      await loadDatabases();
      renderHealth(); setupKindFilter();
      L.libs = []; L.activeId = null; L.path = ''; L.crumbs = [];
      await refreshLibraries();
    } catch (e) {
      L.health = null; L.booted = false;
      $('fc-lib-offline').hidden = false;
      $('fc-lib-wrap').hidden = true;
      showExports(false);
      $('fc-lib-engine').textContent = (L.storeMode === 'browser' ? 'Browser storage is not available. ' : 'Local catalog server not found. ') + (e && e.message ? e.message : '');
    } finally { L.booting = false; }
  }
  function closeLibrary() {
    L.open = false;
    clearTimeout(L.pollTimer); L.pollTimer = 0;
    closeText();
    hideCtx();
    $('fc-library').hidden = true;
    document.body.classList.remove('lib-mode');
    window.dispatchEvent(new CustomEvent('fc-library-close'));
  }

  /* ---------- events ---------- */
  function onActionClick(e) {
    if (!e.target.closest || !e.target.closest('#fc-lib-ctx')) hideCtx();
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    const a = btn.dataset.action;
    if (!a || a.indexOf('lib-') !== 0) return;
    if (a === 'lib-select') { selectLibrary(Number(btn.dataset.id)); return; }
    if (a === 'lib-suggest') {
      $('fc-lib-kind').value = btn.dataset.kind || 'folder';
      $('fc-lib-name').value = btn.dataset.name || '';
      $('fc-lib-path').value = btn.dataset.path || '';
      L.autoName = '';
      $('fc-lib-add-err').textContent = '';
      return;
    }
    if (a === 'lib-pick-folder') { $('fc-lib-folder').click(); return; }
    if (a === 'lib-tab') { setTab(btn.dataset.ltab, true); return; }
    if (a === 'lib-crumb' || a === 'lib-folder') { loadBrowse(btn.dataset.path || '', true); return; }
    if (a === 'lib-browse-more') { loadBrowse(L.path, false); return; }
    if (a === 'lib-search-more') { loadSearch(false); return; }
    if (a === 'lib-open') { openRow(Number(btn.dataset.id)); return; }
    if (a === 'lib-text') { openText(Number(btn.dataset.id)); return; }
    if (a === 'lib-text-close') { closeText(); return; }
    if (a === 'lib-text-copy') { copyText(); return; }
    if (a === 'lib-rescan') { rescanActive(false); return; }
    if (a === 'lib-ocr') { ocrActive(); return; }
    if (a === 'lib-remove') { removeActive(); return; }
    if (a === 'lib-retry') { loadActive(); return; }
    if (a === 'lib-close') { closeLibrary(); return; }
    if (a === 'lib-db-new') { createDatabase(); return; }
    if (a === 'lib-db-rename') { renameDatabase(); return; }
    if (a === 'lib-db-remove') { removeDatabase(); return; }
    if (a === 'lib-store-sel') { const sel = $('fc-lib-sel-db'); if (sel) L.selTo = sel.value; storeInDatabase(sel ? sel.value : '', selectionItems()); return; }
    if (a === 'lib-sel-clear') { resetSelection(); return; }
    if (a === 'lib-store-ctx') { const dbSlug = btn.dataset.db; const info = L.ctx; hideCtx(); if (info) storeInDatabase(dbSlug, info.items); return; }
    if (a === 'lib-ctx-select') { const t = L.ctx && L.ctx.target; hideCtx(); if (t) { L.sel.set(selKey(t), { libraryId: t.libraryId, type: t.type, relPath: t.relPath }); syncChecks(); updateSelBar(); } return; }
    if (a === 'lib-pull-again') { pullAgainActive(); return; }
    if (a === 'lib-mode') { switchMode(btn.dataset.mode); return; }
    if (a === 'lib-browser-add') { addBrowserFolder(); return; }
    if (a === 'lib-db-save') { saveBrowserDb(); return; }
    if (a === 'lib-db-clear') { clearBrowserDb(); return; }
    if (a === 'lib-db-default') { setDefaultDb(); return; }
  }

  function initCatalog() {
    document.addEventListener('click', onActionClick);
    window.addEventListener('fc-library-open', openLibrary);
    document.addEventListener('click', (e) => {
      if (L.storeMode !== 'browser' || !L.open) return;
      const a = e.target.closest && e.target.closest('#fc-lib-export, #fc-lib-export-csv');
      if (!a) return;
      e.preventDefault();
      exportBrowser(a.id === 'fc-lib-export-csv' ? 'csv' : 'jsonl');
    });
    document.addEventListener('change', (e) => {
      const t = e.target;
      if (!t || !t.dataset) return;
      if (t.matches && t.matches('input[data-action="lib-sel"]')) {
        const item = { libraryId: Number(t.dataset.libId), type: t.dataset.type, relPath: t.dataset.path };
        if (t.checked) L.sel.set(selKey(item), item); else L.sel.delete(selKey(item));
        const row = t.closest('.fc-lib-row');
        if (row) row.classList.toggle('sel', t.checked);
        updateSelBar();
      } else if (t.id === 'fc-lib-sel-db') {
        L.selTo = t.value;
      }
    });
    const libRoot = document.getElementById('fc-library');
    if (libRoot) {
      libRoot.addEventListener('contextmenu', (e) => {
        if (!L.open) return;
        const row = e.target.closest && e.target.closest('.fc-lib-row[data-lib-id]');
        if (!row) return;
        e.preventDefault();
        const nameEl = row.querySelector('.fc-lib-name');
        showCtx(e.clientX, e.clientY, {
          libraryId: Number(row.dataset.libId), type: row.dataset.rowType === 'folder' ? 'folder' : 'file',
          relPath: row.dataset.relPath, name: (nameEl ? nameEl.textContent : row.dataset.relPath).trim(),
        });
      });
    }
    window.addEventListener('resize', hideCtx);
    window.addEventListener('scroll', hideCtx, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideCtx(); });
    const dbSel = $('fc-lib-db');
    if (dbSel) dbSel.addEventListener('change', () => switchDatabase(dbSel.value));
    const dbName = $('fc-lib-db-name');
    if (dbName) dbName.addEventListener('input', () => { const err = $('fc-lib-db-err'); if (err) err.textContent = ''; });

    const scanBtn = $('fc-lib-scan');
    if (scanBtn) scanBtn.addEventListener('click', addScanSource);
    const pathIn = $('fc-lib-path');
    const nameIn = $('fc-lib-name');
    if (pathIn) pathIn.addEventListener('input', () => {
      $('fc-lib-add-err').textContent = '';
      const base = pathBase(pathIn.value);
      if (!nameIn.value.trim() || nameIn.value.trim() === L.autoName) { nameIn.value = pathIn.value.trim() ? base : ''; L.autoName = pathIn.value.trim() ? base : ''; }
    });
    if (nameIn) nameIn.addEventListener('input', () => { $('fc-lib-add-err').textContent = ''; });
    const pick = $('fc-lib-folder');
    if (pick) pick.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (files.length) uploadFromFileList(files);
    });
    const dz = $('fc-lib-dropzone');
    if (dz) {
      dz.addEventListener('click', () => $('fc-lib-folder').click());
      dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('fc-lib-folder').click(); } });
    }
    const q = $('fc-lib-q');
    let searchTimer = 0;
    if (q) {
      q.addEventListener('input', () => {
        L.q = q.value;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          if (!L.open) return;
          if (L.tab !== 'search') setTab('search', false);
          loadSearch(true);
        }, 220);
      });
      q.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { clearTimeout(searchTimer); if (L.tab !== 'search') setTab('search', false); loadSearch(true); }
      });
    }
    const mode = $('fc-lib-mode');
    if (mode) mode.addEventListener('change', () => { L.mode = mode.value; if (L.tab !== 'search') setTab('search', false); loadSearch(true); });
    const kindf = $('fc-lib-kindf');
    if (kindf) kindf.addEventListener('change', () => { L.kind = kindf.value; if (L.tab !== 'search') setTab('search', false); loadSearch(true); });
    const sort = $('fc-lib-sort');
    if (sort) sort.addEventListener('change', () => { L.sort = sort.value; if (L.tab !== 'search') setTab('search', false); loadSearch(true); });

    const tm = $('fc-lib-textmodal');
    if (tm) tm.addEventListener('mousedown', (e) => { if (e.target === tm) closeText(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && tm && !tm.hidden) closeText();
    });

    let dragDepth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0;
    window.addEventListener('dragenter', (e) => {
      if (!L.open || !hasFiles(e)) return;
      e.preventDefault(); dragDepth++;
      if (dz) dz.classList.add('fc-over');
    });
    window.addEventListener('dragover', (e) => {
      if (!L.open || !hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      if (dz) dz.classList.add('fc-over');
    });
    window.addEventListener('dragleave', (e) => {
      if (!L.open) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth && dz) dz.classList.remove('fc-over');
    });
    window.addEventListener('drop', (e) => {
      if (!L.open) return;
      if (!hasFiles(e)) return;
      e.preventDefault(); dragDepth = 0;
      if (dz) dz.classList.remove('fc-over');
      handleDrop(e);
    });
    applyModeUI();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initCatalog);
  else initCatalog();

  // Small hook for tests and debugging.
  window.FileCraftCatalog = { state: L, refreshLibraries, openLibrary };
})();
