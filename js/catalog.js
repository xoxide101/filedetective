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
  /* Files over this size open in FileCraft's partial-read mode: only the first part is fetched. */
  const BIG_OPEN_BYTES = 256 * 1024 * 1024;
  const BIG_HEAD_BYTES = 1024 * 1024;
  /* Clean names: remember the mode, the force tick and the tick of each name between runs (shared key with app.js). */
  const CLEAN_PREFS_KEY = 'fc-clean-prefs-v1';
  function loadCleanPrefs() {
    try { const raw = localStorage.getItem(CLEAN_PREFS_KEY); const o = raw ? JSON.parse(raw) : null; return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; }
  }
  function trimTickMap(map) {
    if (!map || typeof map !== 'object') return;
    const ks = Object.keys(map);
    if (ks.length > 400) for (const k of ks.slice(0, ks.length - 400)) delete map[k];
  }
  function saveCleanPrefs(patch) {
    try {
      const next = Object.assign({}, loadCleanPrefs(), patch || {});
      trimTickMap(next.caseTicks); trimTickMap(next.libTicks);
      localStorage.setItem(CLEAN_PREFS_KEY, JSON.stringify(next));
    } catch (e) { /* browser memory off */ }
  }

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
  /* Floating status bar on the file detective page (bottom of the window). Empty text hides it. */
  function announceScan(text) {
    try { window.dispatchEvent(new CustomEvent('fc-scanbar', { detail: { text: text || '' } })); } catch (e) { /* ignore */ }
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

  const BROWSE_SORTS = [['name', 'Name A–Z'], ['name-desc', 'Name Z–A'], ['size', 'Largest first'], ['size-asc', 'Smallest first'], ['newest', 'Newest first'], ['oldest', 'Oldest first'], ['type', 'Type']];
  const L = {
    open: false, booted: false, booting: false, health: null, libs: [],
    activeId: null, tab: 'browse', q: '', mode: 'all', kind: '', sort: 'relevance', path: '',
    crumbs: [], folders: [], browseFiles: [], totalFiles: 0,
    rows: [], total: 0, tookMs: 0, searchFts: false,
    loading: false, loadToken: 0, pollTimer: 0, activeWasBusy: false, needLoad: false,
    uploading: false, upload: null, storage: null, textFile: null, textUrl: null, autoName: '',
    db: '', dbs: [], dbBusy: false, sel: new Map(), selTo: '', ctx: null, found: null,
    storeMode: 'browser', serverAvailable: false, bootedMode: '',
    an: { path: '', minMB: '', maxMB: '', olderDays: '', ext: '', exclude: '' }, analysis: null, anSnaps: [], anCompare: null,
    filesOpen: false, filesData: null, filesBuilder: null, firstRunBusy: false,
    view: 'list', tabs: [], curTab: '', tabsKey: '', pins: [], pinsKey: '', dragTab: '',
    bsort: 'name', fq: '', hist: [], hi: -1, selAnchorKey: '', selShift: false,
    pal: { open: false, q: '', items: [], active: 0, token: 0, timer: 0 },
    qp: { open: false, id: 0, rows: [], index: 0, url: '', token: 0 },
    cmp: null, cmpToken: 0, clean: null, landDb: false, rmPending: 0,
    dl: { items: [], settings: null, loading: false, loaded: false, timer: 0, err: '', form: { url: '', filename: '', sha256: '', target: '' } },
  };
  function modeDbKey() { return L.storeMode === 'browser' ? 'fc-lib-db-browser' : 'fc-lib-db'; }
  try {
    const savedMode = window.localStorage && localStorage.getItem('fc-lib-mode');
    L.storeMode = savedMode === 'server' ? 'server' : 'browser';
    const savedDb = window.localStorage && localStorage.getItem(modeDbKey());
    L.db = savedDb || (L.storeMode === 'browser' ? '' : 'default');
    /* Browser open: the database in use last time (saved), else the Master DB. */
    if (L.storeMode === 'browser' && !L.db && window.FileCraftBrowser && window.FileCraftBrowser.defaultSlug) {
      const master = window.FileCraftBrowser.defaultSlug();
      if (master) L.db = master;
    }
    if (localStorage.getItem('fc-lib-view') === 'grid') L.view = 'grid';
    const savedSort = localStorage.getItem('fc-lib-bsort');
    if (savedSort && BROWSE_SORTS.some((s) => s[0] === savedSort)) L.bsort = savedSort;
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
      const row = cb.closest('.fc-lib-row, .fc-lib-card');
      if (row) row.classList.toggle('sel', on);
    });
  }
  function hideCtx() { const el = $('fc-lib-ctx'); if (el) el.hidden = true; L.ctx = null; }
  function resetSelection() {
    L.sel.clear(); L.selTo = ''; L.selAnchorKey = ''; hideCtx(); syncChecks(); updateSelBar();
  }
  function updateSelBar() {
    const bar = $('fc-lib-selbar'); if (!bar) return;
    const n = L.sel.size;
    if (!n) { bar.hidden = true; bar.innerHTML = ''; return; }
    const targets = L.dbs.filter((d) => d.slug !== L.db && !d.temp);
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
    const targets = L.dbs.filter((d) => d.slug !== L.db && !d.temp);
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
  /* Right-click menu for a source in the Sources list (and for All sources). */
  function showSourceCtx(x, y, lib) {
    const el = $('fc-lib-ctx'); if (!el) return;
    let html = '';
    if (!lib) {
      L.ctx = { kind: 'source', libId: 0 };
      html += '<div class="fc-lib-ctx-head">All sources</div>';
      html += '<button type="button" role="menuitem" data-action="lib-sctx-search" data-id="0" title="Search the files of every source in this database."><b>Search all sources</b><small>Search names and text in every source</small></button>';
    } else {
      L.ctx = { kind: 'source', libId: lib.id };
      const isPull = lib.source === 'pull';
      const count = Number(lib.fileCount || 0).toLocaleString('en-US');
      html += '<div class="fc-lib-ctx-head">' + esc(lib.name) + '</div>';
      html += '<div class="fc-lib-ctx-sub">Source · ' + count + ' file' + (lib.fileCount === 1 ? '' : 's') + ' · ' + fmtBytes(lib.totalBytes) + '</div>';
      html += '<button type="button" role="menuitem" data-action="lib-sctx-open" data-id="' + lib.id + '" title="Show the folders and files of this source."><b>Open source</b><small>Show its folders and files</small></button>';
      html += '<button type="button" role="menuitem" data-action="lib-sctx-search" data-id="' + lib.id + '" title="Search the files of this source only."><b>Search this source</b><small>Search names and text in this source</small></button>';
      html += isPull
        ? '<button type="button" role="menuitem" data-action="lib-sctx-pull" data-id="' + lib.id + '"><b>Pull again</b><small>Copy the latest files from the first database</small></button>'
        : '<button type="button" role="menuitem" data-action="lib-sctx-rescan" data-id="' + lib.id + '"><b>Rescan source</b><small>Read the folder again</small></button>';
      if (!isPull) html += '<button type="button" role="menuitem" data-action="lib-sctx-pin" data-id="' + lib.id + '"><b>Pin to Quick access</b><small>Keep this source at hand</small></button>';
      html += '<div class="fc-lib-ctx-sep" role="separator"></div>';
      html += '<button type="button" role="menuitem" class="fc-danger" data-action="lib-sctx-remove" data-id="' + lib.id + '" title="Remove this source from this database. You must confirm first."><b>Remove from here…</b><small>Ask first, then remove this source</small></button>';
    }
    el.innerHTML = html;
    el.hidden = false;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    el.style.left = Math.max(8, Math.min(x, vw - rect.width - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(y, vh - rect.height - 8)) + 'px';
  }
  /* Right-click menu for a Quick access pin. */
  function showPinCtx(x, y, pinRow) {
    const el = $('fc-lib-ctx'); if (!el) return;
    const btn = pinRow.querySelector('.fc-lib-pin');
    const id = btn ? btn.dataset.id : '';
    const pin = L.pins.find((p) => p.id === id);
    if (!pin) return;
    L.ctx = { kind: 'pin', id };
    el.innerHTML = '<div class="fc-lib-ctx-head">' + esc(pin.name || 'Pinned folder') + '</div>' +
      '<button type="button" role="menuitem" data-action="lib-pin-open" data-id="' + esc(id) + '"><b>Open pinned folder</b></button>' +
      '<div class="fc-lib-ctx-sep" role="separator"></div>' +
      '<button type="button" role="menuitem" class="fc-danger" data-action="lib-pin-del" data-id="' + esc(id) + '"><b>Remove pin</b><small>Takes it off Quick access only</small></button>';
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
        '<button class="btn sm" type="button" data-action="lib-qp" data-id="' + row.id + '" title="Quick preview">Preview</button>' +
        '<button class="btn sm" type="button" data-action="lib-open" data-id="' + row.id + '">Open</button>' +
        (row.textChars > 0 ? '<button class="btn sm" type="button" data-action="lib-text" data-id="' + row.id + '">Text</button>' : '') +
      '</div>' +
    '</div>';
  }
  function fileGridHTML(row, tokens, showSnippet) {
    const folder = folderOf(row.relPath);
    const loc = [row.libraryName || '', folder].filter(Boolean).join(' / ') || 'In this folder';
    const chip = String(row.ext || row.kind || 'file').toUpperCase().slice(0, 5);
    const hasLib = row.libraryId != null;
    const pick = hasLib ? checkHTML(row.libraryId, 'file', row.relPath, row.name) : '';
    const selCls = hasLib && isSel(row.libraryId, 'file', row.relPath) ? ' sel' : '';
    const snip = showSnippet && row.snippet ? '<div class="fc-lib-snip">' + snippetHTML(row.snippet) + '</div>' : '';
    return '<div class="fc-lib-card' + selCls + '" data-lib-id="' + (hasLib ? Number(row.libraryId) : '') + '" data-rel-path="' + esc(row.relPath) + '" data-row-type="file">' +
      '<div class="fc-lib-card-top">' + pick + '<span class="fc-chip" style="--k:' + esc(kindColor(row.kind)) + '" aria-hidden="true">' + esc(chip) + '</span>' +
      '<div class="fc-lib-info"><div class="fc-lib-name"><button type="button" data-action="lib-open" data-id="' + row.id + '" title="Open in FileCraft">' + highlight(row.name, tokens) + '</button></div>' +
      '<div class="fc-lib-path">' + highlight(loc, tokens) + '</div></div></div>' +
      '<div class="fc-lib-meta"><span>' + esc(kindLabel(row.kind)) + '</span><span>' + fmtBytes(row.size) + '</span><span>' + esc(fmtDate(row.mtimeMs)) + '</span>' + tagHTML(row) + '</div>' + snip +
      '<div class="fc-lib-rowacts"><button class="btn sm" type="button" data-action="lib-qp" data-id="' + row.id + '">Preview</button><button class="btn sm" type="button" data-action="lib-open" data-id="' + row.id + '">Open</button>' +
      (row.textChars > 0 ? '<button class="btn sm" type="button" data-action="lib-text" data-id="' + row.id + '">Text</button>' : '') + '</div></div>';
  }
  function folderGridHTML(lib, f) {
    const selCls = isSel(lib.id, 'folder', f.relPath) ? ' sel' : '';
    return '<div class="fc-lib-card fc-lib-folder' + selCls + '" data-lib-id="' + Number(lib.id) + '" data-rel-path="' + esc(f.relPath) + '" data-row-type="folder">' +
      '<div class="fc-lib-card-top">' + checkHTML(lib.id, 'folder', f.relPath, f.name) + '<span class="fc-chip" style="--k:#8a6d1f" aria-hidden="true">DIR</span>' +
      '<div class="fc-lib-info"><div class="fc-lib-name"><button type="button" data-action="lib-folder" data-path="' + esc(f.relPath) + '">' + esc(f.name) + '</button></div><div class="fc-lib-path">' + esc(lib.name) + '</div></div></div>' +
      '<div class="fc-lib-meta"><span>Folder</span><span>' + Number(f.fileCount || 0).toLocaleString('en-US') + ' file' + (f.fileCount === 1 ? '' : 's') + '</span><span>' + fmtBytes(f.totalBytes) + '</span></div>' +
      '<div class="fc-lib-rowacts"><button class="btn sm" type="button" data-action="lib-folder" data-path="' + esc(f.relPath) + '">Open folder</button></div></div>';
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
  /* The last scan in one line, with every detail (and what could not be read) in its hover tip. */
  function scanLine(lib) {
    const s = lib.lastScan;
    if (!s && !lib.note) return '';
    const n = (x) => Number(x || 0).toLocaleString('en-US');
    const text = s ? 'Last scan ' + fmtDate(s.at) + ': ' + n(s.files) + ' files in ' + n(s.folders) + ' folders' + (s.reused ? ' · ' + n(s.reused) + ' unchanged' : '') + (s.removed ? ' · ' + n(s.removed) + ' gone' : '') + (s.problems ? ' · ' + n(s.problems) + ' could not be read' : ' · all read') : '';
    const tip = [text].concat(s && s.errors && s.errors.length ? ['Could not be read:'].concat(s.errors.slice(0, 25)) : [], lib.note ? [lib.note] : []).filter(Boolean).join('\n');
    return '<small class="' + (s && s.problems ? 'fc-lib-bad' : 'fc-lib-hint') + '" title="' + esc(tip) + '">' + esc(text) + (lib.note ? (text ? ' · ' : '') + esc(lib.note) : '') + (s && s.problems ? ' · hover for the list' : '') + '</small>';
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
        ? (lib.dbFile ? 'In this browser · database file ' + lib.dbFile : 'In this browser · files kept in browser storage') + ' · ' + counts + (lib.lastScanAt ? ' · scanned ' + fmtDate(lib.lastScanAt) : '')
        : (lib.source === 'upload' ? 'Copied into FileCraft' : lib.rootPath) + ' · ' + sourceKindLabel(lib.kind) + ' · ' + counts + (lib.lastScanAt ? ' · scanned ' + fmtDate(lib.lastScanAt) : ''));
    bar.innerHTML = '<div class="fc-lib-srcinfo"><b>' + esc(lib.name) + '</b><small>' + esc(sub) + '</small>' +
      (isPull ? '<small>Edit the selection in the first database, then press Pull again. Files stay on disk. Removing this copy does not touch the first database.</small>' : '') +
      (lib.status === 'error' && lib.error ? '<small class="fc-lib-bad">Last scan failed: ' + esc(lib.error) + '</small>' : '') + scanLine(lib) + '</div>' +
      '<div class="fc-lib-srcacts">' +
        (L.storeMode === 'browser' && !isPull && !busy && lib.dbFile && lib.handleKey && window.FileCraftNames
          ? '<button class="btn sm" type="button" data-action="lib-clean-open" title="Rename the files and folders in this folder to safe English names on disk">Clean names…</button>'
          : '') +
        (L.storeMode === 'browser' && !lib.handleKey && lib.source !== 'pull' && window.FileCraftReconnect ? '<button class="btn sm" type="button" data-action="lib-reconnect" title="Link this source to its real folder again (pick it once, read only), so its files open after a reload. Nothing is copied or written.">🔗 Reconnect folder…</button>' : '') +
        (L.storeMode === 'browser' && window.FileCraftTreeSize ? '<button class="btn sm" type="button" data-action="lib-treesize" title="Tree size: space used by folders and file types, and every file in one list (sort, search)">Tree size</button>' : '') +
        (L.storeMode === 'browser' && window.FileCraftSaveList ? '<button class="btn sm" type="button" data-action="lib-savelist" title="Save List: each stage of this folder (files, Explorer, identify, duplicates, formats…) shows ✔ only after its check passes">Save List</button>' : '') +
        '<button class="btn sm" type="button" data-action="lib-cmp-open" title="Compare this folder with another source or folder">Compare…</button>' +
        '<button class="btn sm" type="button" data-action="lib-pin-add" title="Add this folder to Quick access">Pin folder</button>' +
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
    const nav = '<span class="fc-lib-nav" role="group" aria-label="Folder navigation">' +
      '<button class="btn sm" type="button" data-action="lib-nav-back" title="Back (Alt+Left)"' + (L.hi > 0 ? '' : ' disabled') + '>← Back</button>' +
      '<button class="btn sm" type="button" data-action="lib-nav-fwd" title="Forward (Alt+Right)"' + (L.hi >= 0 && L.hi < L.hist.length - 1 ? '' : ' disabled') + '>Forward →</button>' +
      '<button class="btn sm" type="button" data-action="lib-nav-up" title="Up one folder (Alt+Up)"' + (L.path ? '' : ' disabled') + '>Up ↑</button>' +
      '</span>';
    const path = [];
    L.crumbs.forEach((c, i) => {
      if (i) path.push('<span class="fc-lib-sep">/</span>');
      path.push(i === L.crumbs.length - 1 ? '<span aria-current="page">' + esc(c.name) + '</span>' : '<button type="button" data-action="lib-crumb" data-path="' + esc(c.path) + '">' + esc(c.name) + '</button>');
    });
    const sorts = '<select id="fc-lib-bsort" aria-label="Sort this folder" title="Sort files in this folder">' +
      BROWSE_SORTS.map((s) => '<option value="' + s[0] + '"' + (s[0] === L.bsort ? ' selected' : '') + '>' + s[1] + '</option>').join('') + '</select>';
    const tools = '<span class="fc-lib-browsetools">' +
      '<input type="search" id="fc-lib-fq" placeholder="Filter in this folder" aria-label="Filter files and folders in this folder" autocomplete="off" value="' + esc(L.fq || '') + '">' +
      sorts +
      '<button class="btn sm" type="button" data-action="lib-sel-all" title="Select all files and folders shown here (Ctrl+A)">Select all shown</button>' +
      '</span>';
    el.innerHTML = nav + '<span class="fc-lib-crumbpath">' + path.join('') + '</span>' + tools;
  }
  function renderProgress() {
    const el = $('fc-lib-progress');
    if (!el) return;
    if (L.upload) {
      const u = L.upload;
      el.hidden = false;
      let label;
      if (u.scan) {
        label = u.phase === 'reading'
          ? 'Reading folder ' + esc(u.name) + '… ' + Number(u.done || 0).toLocaleString('en-US') + ' files found'
          : (u.phase === 'scanning' ? 'Scanning ' : 'Saving ') + esc(u.name) + ' · ' + u.done + ' of ' + u.total + ' files';
      } else {
        label = u.indexing ? 'Copy finished. Indexing and OCR…' : 'Copying ' + u.name + ' · ' + u.done + ' of ' + u.total + ' files · ' + fmtBytes(u.bytesDone) + ' of ' + fmtBytes(u.bytesTotal) + (u.current ? ' · ' + esc(String(u.current).slice(-70)) : '');
      }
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
  function addSourceButtonsHTML() {
    return '<div class="fc-lib-emptyacts">' +
      (L.storeMode === 'browser'
        ? '<button class="btn sm primary" type="button" data-action="lib-browser-add">Add folder…</button>'
        : '<button class="btn sm primary" type="button" data-action="lib-pick-folder">Choose folder…</button>') +
      '<button class="btn sm" type="button" data-action="lib-add-files" title="Add single files to the current database as a new source.">Add files…</button>' +
    '</div>';
  }
  function showNoSource() {
    setMeta('');
    renderCrumbs();
    const nm = currentDbName();
    const dbTxt = nm ? '<b>"' + esc(nm) + '"</b>' : 'this database';
    if (!L.libs.length) {
      if (L.storeMode === 'browser') showEmpty('<b>No files yet in ' + dbTxt + '.</b> Add a folder or single files to this database. Its folders and files show here in the tree, ready to open, preview and search.' + addSourceButtonsHTML());
      else showEmpty('<b>No sources yet in ' + dbTxt + '.</b> Type a folder path on the left and press <b>Scan folder</b>, or add a folder or files here. The folder tree stays the same under its source.' + addSourceButtonsHTML());
    } else showEmpty('<b>Pick a source</b> on the left to browse its folder tree, or press <b>All sources</b> and type in the search box.');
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
  /* Land on the content of the database in use: Browse tab, first source, and load it again. */
  function landContent() {
    L.landDb = false;
    L.needLoad = true;
    landOnDatabase();
  }
  /* After a database selection: show its files in the folder tree (Browse), or the add buttons when it is empty. */
  function landOnDatabase() {
    const libs = L.libs || [];
    if (!libs.length) {
      L.activeId = 0; L.path = ''; L.tab = 'browse';
    } else {
      if (!(L.activeId > 0 && libs.some((l) => l.id === L.activeId))) { L.activeId = libs[0].id; L.path = ''; }
      if (L.tab !== 'browse') L.tab = 'browse';
    }
    resetBrowseNav();
    L.crumbs = []; L.folders = []; L.browseFiles = []; L.rows = []; L.totalFiles = 0; L.total = 0; L.loading = false; L.loadToken++;
    syncTab();
    renderSources(); renderSourceBar(); renderWorkTabs(); renderPins(); renderViewBtns(); renderProgress(); renderTabs(); renderCrumbs();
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
    if (L.tabsKey !== tabsKey() || !L.tabs.length) {
      loadTabsFor(tabsKey());
      if (L.activeId > 0 && !L.libs.some((l) => l.id === L.activeId)) {
        L.activeId = L.libs.length ? L.libs[0].id : 0; L.path = ''; L.tab = 'browse';
        syncTab();
      }
      L.needLoad = true;
    } else {
      syncTab();
    }
    if (L.pinsKey !== pinsKey()) loadPinsFor(pinsKey());
    renderSources(); renderSourceBar(); renderWorkTabs(); renderPins(); renderViewBtns(); renderProgress(); renderTabs();
    if (L.landDb) {
      L.landDb = false;
      L.needLoad = true;
      landOnDatabase();
    }
    if (L.needLoad) {
      if (L.open) {
        L.needLoad = false;
        const lib = activeLib();
        L.activeWasBusy = lib ? isBusy(lib) : false;
        await loadActive();
      }
    } else if (L.open) {
      const lib = activeLib();
      const busy = isBusy(lib);
      if (lib && L.activeWasBusy && !busy) {
        L.activeWasBusy = false;
        await loadActive();
      } else if (lib) {
        L.activeWasBusy = busy;
      }
    }
    schedulePoll();
    window.dispatchEvent(new CustomEvent('fc-library-changed'));
  }
  async function selectLibrary(id) {
    L.activeId = id;
    L.path = '';
    resetBrowseNav();
    L.tab = id === 0 ? 'search' : 'browse';
    syncTab();
    renderSources(); renderSourceBar(); renderWorkTabs(); renderTabs();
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
    if (L.tab === 'analysis') return loadAnalysis();
    if (L.tab === 'storage') return loadStorage();
    if (L.tab === 'downloads') return loadDownloads();
  }
  function setTab(tab, load) {
    if (tab === 'browse' && L.activeId === 0 && L.libs.length) {
      L.activeId = L.libs[0].id; L.path = '';
      renderSources(); renderSourceBar();
    }
    if (tab !== 'downloads') stopDlPoll();
    L.tab = tab;
    syncTab();
    renderTabs(); renderWorkTabs(); renderCrumbs();
    if (!load) return;
    if (tab === 'browse') { if (L.activeId > 0) loadBrowse(L.path, true); else showNoSource(); }
    else if (tab === 'search') loadSearch(true);
    else if (tab === 'analysis') loadAnalysis();
    else if (tab === 'storage') loadStorage();
    else if (tab === 'downloads') loadDownloads();
  }

  /* ---------- database file manager (Master DB + folder DB files) ---------- */
  function downloadText(filename, text, type) {
    try {
      const blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 2000);
      return true;
    } catch (e) { toast('Could not save the file: ' + (e.message || e)); return false; }
  }
  async function openFilesModal() {
    const m = $('fc-lib-filesmodal');
    if (!m) return;
    L.filesOpen = true;
    m.hidden = false;
    L.filesBuilder = null; renderFilesBuilder();
    const err = $('fc-lib-files-err'); if (err) err.textContent = '';
    const list = $('fc-lib-files-list'); if (list) list.innerHTML = '<p class="fc-lib-hint">Reading database files…</p>';
    try { await refreshFilesModal(); }
    catch (e) { if (err) err.textContent = e.message || String(e); }
  }
  function closeFilesModal() {
    const m = $('fc-lib-filesmodal');
    if (m) m.hidden = true;
    L.filesOpen = false;
    L.filesBuilder = null; renderFilesBuilder();
  }
  async function refreshFilesModal() {
    if (!L.filesOpen) return;
    const data = await api('/api/databases?details=1');
    const libsByDb = {};
    if (L.storeMode === 'browser' && window.FileCraftBrowser) {
      for (const d of data.databases || []) {
        try { const out = await window.FileCraftBrowser.api('/api/libraries', {}, d.slug); libsByDb[d.slug] = out.libraries || []; }
        catch (e) { libsByDb[d.slug] = []; }
      }
    } else {
      for (const d of data.databases || []) libsByDb[d.slug] = d.sources || [];
    }
    L.filesData = { current: data.current || { slug: L.db }, dbs: data.databases || [], libsByDb };
    renderFilesModal();
  }
  function renderFilesModal() {
    if (!L.filesData) return;
    const box = $('fc-lib-files-list'); if (!box) return;
    const browser = L.storeMode === 'browser';
    const tag = window.FileCraftBrowser ? window.FileCraftBrowser.tag() : '';
    const dbs = L.filesData.dbs || [];
    const curSlug = L.db;
    if ($('fc-lib-files-sub')) $('fc-lib-files-sub').textContent = browser
      ? 'Folder database files and database copies in this browser (' + tag + ').'
      : 'SQLite database files on the local server.';
    if ($('fc-lib-files-hint')) $('fc-lib-files-hint').textContent = browser
      ? 'A folder database file is inside a linked folder and is written again after every change. Press Save file to write one now. Use Save copy to save a JSON copy of a database. Load file as database makes a new database from a .filedb.json file. To use, rename, remove or make a database primary, use the Databases list.'
      : 'Server databases are SQLite files in the server data folder. New database with folders creates a database from the folders you pick (Documents, OneDrive, Google Drive, or a QNAP/NAS path). Each database shows the folders inside it. To use, rename, remove or add folders, use the Databases list.';
    const imp = document.querySelector('[data-action="lib-files-import"]'); if (imp) imp.hidden = !browser;
    const ndb = document.querySelector('[data-action="lib-files-newdb"]'); if (ndb) ndb.hidden = browser;
    const html = [];
    for (const d of dbs) {
      const master = browser ? !!d.isDefault : d.slug === 'default';
      const libs = L.filesData.libsByDb[d.slug] || [];
      const filesCount = libs.reduce((s, l) => s + (Number(l.fileCount) || 0), 0);
      const bytes = libs.reduce((s, l) => s + (Number(l.totalBytes) || 0), 0);
      html.push('<div class="fc-lib-filecard fc-lib-filedb' + (d.slug === curSlug ? ' on' : '') + '">' +
        '<div class="fc-lib-filerow"><div class="fc-lib-filemain">' +
          '<b>' + esc(d.name) + '</b> <span class="fc-lib-tag' + (master ? ' ok' : '') + '">' + (master ? 'MASTER DB' : 'DB') + '</span>' + (d.slug === curSlug ? ' <span class="fc-lib-tag ok">in use</span>' : '') +
          '<br><span class="fc-lib-path">' + (browser ? 'Saved in this browser · slug ' + esc(d.slug) : esc(d.path || d.slug)) + '</span>' +
          '<div class="fc-lib-meta"><span>' + libs.length + ' folder' + (libs.length === 1 ? '' : 's') + ' · ' + (filesCount === 1 ? '1 file' : filesCount + ' files') + ' · ' + fmtBytes(bytes) + (browser ? '' : ' · SQLite on the local server') + '</span></div>' +
        '</div><div class="fc-lib-fileacts">' +
          (browser ? '' : '<button class="btn sm" type="button" data-action="lib-fm-addfolders" data-slug="' + esc(d.slug) + '">Add folders…</button>') +
          (browser ? '<button class="btn sm" type="button" data-action="lib-fm-copy" data-slug="' + esc(d.slug) + '">Save copy</button>' : '') +
        '</div></div>');
      if (libs.length) {
        html.push('<div class="fc-lib-folderfiles">');
        for (const l of libs) {
          if (browser) {
            const file = l.dbFile || '';
            html.push('<div class="fc-lib-fileline"><div><b>' + esc(l.name) + '</b> · ' + Number(l.fileCount || 0) + ' files · ' + fmtBytes(l.totalBytes) + '<br><code>' + (file ? esc(file) : 'No folder database file yet') + '</code>' + (l.dbError ? ' <span class="fc-lib-tag bad">' + esc(l.dbError) + '</span>' : '') + '</div><div class="fc-lib-fileacts">' +
              (l.source === 'pull' ? '<span class="fc-lib-hint">Pulled copy (no folder file)</span>' :
                '<button class="btn sm" type="button" data-action="lib-fm-savefile" data-lib="' + l.id + '" data-db="' + esc(d.slug) + '">Save file</button>' +
                (file ? '<button class="btn sm" type="button" data-action="lib-fm-loadfile" data-lib="' + l.id + '" data-db="' + esc(d.slug) + '">Load from file</button>' +
                        '<button class="btn sm" type="button" data-action="lib-fm-renamefile" data-lib="' + l.id + '" data-db="' + esc(d.slug) + '">Rename file</button>' +
                        '<button class="btn sm" type="button" data-action="lib-fm-delfile" data-lib="' + l.id + '" data-db="' + esc(d.slug) + '">Delete file</button>' : '')) +
              '</div></div>');
          } else {
            const pathTxt = l.source === 'pull' ? 'Pulled from another database' : (l.source === 'upload' ? 'Dropped folder copy: ' + (l.rootPath || '') : (l.rootPath || ''));
            const busy = l.status === 'queued' || l.status === 'scanning' || l.status === 'ocr';
            const nf = Number(l.fileCount || 0);
            html.push('<div class="fc-lib-fileline"><div><b>' + esc(l.name) + '</b> · ' + esc(l.source === 'pull' ? 'Pulled copy' : sourceKindLabel(l.kind)) + ' · ' + (nf === 1 ? '1 file' : nf.toLocaleString('en-US') + ' files') + ' · ' + fmtBytes(l.totalBytes) + (busy ? ' · <span class="fc-lib-tag ocr">' + esc(l.status) + '</span>' : '') + (l.status === 'error' ? ' · <span class="fc-lib-tag bad">error</span>' : '') + '<br><code>' + esc(pathTxt) + '</code></div></div>');
          }
        }
        html.push('</div>');
      } else {
        html.push('<p class="fc-lib-hint" style="margin:6px 0 0">' + (browser ? 'No sources in this database. Add a folder to make a folder DB file inside it.' : 'No folders in this database yet. Use Add folder on the left, or Add folders… here.') + '</p>');
      }
      html.push('</div>');
    }
    box.innerHTML = html.length ? html.join('') : '<p class="fc-lib-hint">No databases yet.</p>';
  }
  /* ---------- Build 35: database folders builder (local server) ---------- */
  function pathLeaf(p) {
    const s = String(p || '').replace(/[\\/]+$/, '');
    const parts = s.split(/[\\/]/).filter(Boolean);
    return parts[parts.length - 1] || s || String(p || '');
  }
  function fmBuilderCandidates() {
    const rows = [];
    const seen = new Set();
    const add = (r) => { if (!r.path || seen.has(r.path)) return; seen.add(r.path); rows.push(Object.assign({ checked: false, custom: false, kind: 'folder' }, r)); };
    for (const s of ((L.health && L.health.suggestions) || [])) add({ path: s.path, name: s.label, kind: s.kind || 'folder', from: 'This computer' });
    for (const d of ((L.filesData && L.filesData.dbs) || [])) {
      for (const s of (L.filesData.libsByDb[d.slug] || [])) {
        if (s.source === 'scan' && s.rootPath) add({ path: s.rootPath, name: s.name, kind: s.kind || 'folder', from: 'Used in ' + d.name });
      }
    }
    return rows;
  }
  function fmOpenBuilder(mode, slug) {
    if (L.storeMode !== 'server') { fmErr('Making a database with folders needs Local server. In browser mode, use Add folder.'); return; }
    if (L.dbBusy) return;
    const b = { open: true, mode: mode === 'add' ? 'add' : 'new', slug: slug || '', label: '', name: '', rows: fmBuilderCandidates(), pathInput: '', scan: true };
    if (b.mode === 'add') {
      const d = ((L.filesData && L.filesData.dbs) || []).find((x) => x.slug === slug);
      if (!d) { fmErr('Pick a database first.'); return; }
      b.label = d.name;
    }
    L.filesBuilder = b;
    fmErr('');
    renderFilesBuilder();
    const inp = $('fc-fm-dbname') || $('fc-fm-bpath');
    if (inp) { try { inp.focus(); } catch (e) { /* ignore */ } }
  }
  function fmCloseBuilder() { L.filesBuilder = null; renderFilesBuilder(); }
  function fmSyncBuilder() {
    const b = L.filesBuilder; if (!b) return;
    const nameEl = $('fc-fm-dbname'); if (nameEl) b.name = nameEl.value;
    const pEl = $('fc-fm-bpath'); if (pEl) b.pathInput = pEl.value;
    const sc = $('fc-fm-bscan'); if (sc) b.scan = sc.checked;
    document.querySelectorAll('#fc-lib-fmdb [data-brow]').forEach((cb) => { const r = b.rows[Number(cb.dataset.brow)]; if (r) r.checked = cb.checked; });
  }
  function fmBuilderErr(msg) { const e = $('fc-fm-dberr'); if (e) e.textContent = msg || ''; else if (msg) fmErr(msg); }
  function fmBuilderAddPath() {
    const b = L.filesBuilder; if (!b) return;
    fmSyncBuilder();
    const raw = String(b.pathInput || '').trim();
    if (!raw) { fmBuilderErr('Type a folder path first.'); return; }
    if (b.rows.some((r) => r.path === raw)) { fmBuilderErr('That folder is already in the list.'); return; }
    b.rows.push({ path: raw, name: pathLeaf(raw), kind: 'folder', from: 'Added by you', custom: true, checked: true });
    b.pathInput = '';
    fmBuilderErr('');
    renderFilesBuilder();
    const el = $('fc-fm-bpath'); if (el) { try { el.focus(); } catch (e) { /* ignore */ } }
  }
  function fmBuilderDelPath(idx) {
    const b = L.filesBuilder; if (!b) return;
    fmSyncBuilder();
    if (!b.rows[idx] || !b.rows[idx].custom) return;
    b.rows.splice(idx, 1);
    fmBuilderErr('');
    renderFilesBuilder();
  }
  function renderFilesBuilder() {
    const box = $('fc-lib-fmdb'); if (!box) return;
    const b = L.filesBuilder;
    if (!b || !b.open) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    const title = b.mode === 'add' ? 'Add folders to "' + b.label + '"' : 'New database with folders';
    const rowsHtml = b.rows.length ? b.rows.map((r, i) =>
      '<label class="fc-fm-brow"><input type="checkbox" data-brow="' + i + '"' + (r.checked ? ' checked' : '') + '>' +
      '<span class="fc-fm-bmain"><b>' + esc(r.name) + '</b> <span class="fc-lib-tag">' + esc(sourceKindLabel(r.kind)) + '</span><br><code>' + esc(r.path) + '</code>' +
      (r.from ? ' <small>' + esc(r.from) + '</small>' : '') + '</span>' +
      (r.custom ? '<button class="btn sm" type="button" data-action="lib-fm-bpath-del" data-idx="' + i + '" title="Remove this path">×</button>' : '') +
      '</label>').join('') : '<p class="fc-lib-hint">No common folders found on this computer. Add a folder path below.</p>';
    box.innerHTML = '<div class="fc-lib-fmdbhead"><b>' + esc(title) + '</b><button class="btn sm" type="button" data-action="lib-fm-bcancel">Cancel</button></div>' +
      (b.mode === 'new' ? '<label class="fc-fm-dbname">Database name <input type="text" id="fc-fm-dbname" maxlength="60" placeholder="e.g. QNAP Storage" autocomplete="off" value="' + esc(b.name || '') + '"></label>' : '') +
      '<div class="fc-lib-fmdbhint">Pick the folders for this database. Check My Documents, OneDrive or Google Drive, reuse a folder from another database, or add a network path.</div>' +
      '<div class="fc-fm-brows">' + rowsHtml + '</div>' +
      '<div class="fc-fm-badd"><input type="text" id="fc-fm-bpath" placeholder="Folder or network path, e.g. Z:\\share or \\\\QNAP1\\share" autocomplete="off" spellcheck="false" value="' + esc(b.pathInput || '') + '"><button class="btn sm" type="button" data-action="lib-fm-bpath-add">Add path</button></div>' +
      '<p class="fc-lib-hint">On Windows, map a QNAP or NAS share to a drive letter, or type its network path (\\\\QNAP\\share). On Linux or macOS, mount it and type the mount path.</p>' +
      '<label class="fc-lib-check"><input type="checkbox" id="fc-fm-bscan"' + (b.scan ? ' checked' : '') + '> Scan the folders after saving</label>' +
      '<div class="fc-lib-fileacts fc-lib-fmdbsave"><button class="btn primary sm" type="button" data-action="lib-fm-bsave"' + (L.dbBusy ? ' disabled' : '') + '>' + (b.mode === 'add' ? 'Add folders' : 'Create database') + '</button><button class="btn sm" type="button" data-action="lib-fm-bcancel">Cancel</button></div>' +
      '<p class="fc-lib-err" id="fc-fm-dberr" role="alert"></p>';
  }
  async function fmBuilderSave() {
    const b = L.filesBuilder; if (!b || L.dbBusy) return;
    fmSyncBuilder();
    if (b.mode === 'new' && !String(b.name || '').trim()) { fmBuilderErr('Type a name for the database.'); const n = $('fc-fm-dbname'); if (n) n.focus(); return; }
    const chosen = b.rows.filter((r) => r.checked);
    if (!chosen.length) { fmBuilderErr('Pick at least one folder, or type a folder path and press Add path.'); return; }
    fmBuilderErr('');
    const folders = chosen.map((r) => ({ path: r.path, name: r.name, kind: r.kind }));
    L.dbBusy = true;
    if (L.filesBuilder) renderFilesBuilder();
    const fail = (e) => { const msg = e && e.message ? e.message : String(e); fmBuilderErr(msg); fmErr(msg); };
    try {
      if (b.mode === 'new') {
        const out = await api('/api/databases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: b.name.trim(), folders, scan: b.scan }) });
        rememberDb(out.database.slug);
        L.filesBuilder = null;
        closeFilesModal();
        await refreshAfterDbChange();
        await loadDatabases();
        toast('Created database "' + out.database.name + '"' + (out.added ? ' with ' + out.added + ' folder' + (out.added === 1 ? '' : 's') + '.' : '.'));
      } else {
        const out = await api('/api/databases/' + encodeURIComponent(b.slug) + '/folders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folders, scan: b.scan }) });
        const slug = out.current ? out.current.slug : L.db;
        const dbName = (out.database && out.database.name) || ((dbInfo(slug) || {}).name) || slug;
        rememberDb(slug);
        L.filesBuilder = null;
        closeFilesModal();
        await refreshAfterDbChange();
        await loadDatabases();
        toast(out.added
          ? ('Added ' + out.added + ' folder' + (out.added === 1 ? '' : 's') + ' to "' + dbName + '"' + (out.skipped && out.skipped.length ? ' (' + out.skipped.length + ' already there)' : '') + '.')
          : ('Those folders are already in "' + dbName + '".'));
      }
    } catch (e) { fail(e); }
    finally {
      L.dbBusy = false;
      if (L.filesBuilder) renderFilesBuilder();
      renderDatabases();
    }
  }
  function fmErr(msg) { const e = $('fc-lib-files-err'); if (e) e.textContent = msg || ''; if (msg) toast(msg); }
  async function fmCopy(slug) {
    if (!window.FileCraftBrowser) return;
    try {
      const out = await window.FileCraftBrowser.exportDatabase(slug);
      if (downloadText(out.filename, out.text, out.type)) toast('Saved a copy: ' + out.filename);
    } catch (e) { fmErr('Could not save a copy: ' + (e.message || e)); }
  }
  async function fmImportChange(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file || !window.FileCraftBrowser) return;
    fmErr('');
    try {
      const text = await file.text();
      const out = await window.FileCraftBrowser.importDatabase(text);
      closeFilesModal();
      await switchDatabase(out.slug);
      toast('Loaded database "' + out.name + '" from ' + file.name + '.');
    } catch (err) { fmErr('Could not load the file: ' + (err.message || err)); }
  }
  function fmLibBtn(btn) { return { libId: Number(btn.dataset.lib), db: btn.dataset.db || L.db }; }
  function fmFindLib(dbSlug2, libId) { return ((L.filesData && L.filesData.libsByDb[dbSlug2]) || []).find((l) => l.id === libId) || null; }
  async function fmFolderFile(action, btn) {
    const { libId, db } = fmLibBtn(btn);
    if (!window.FileCraftBrowser) return;
    const lib = fmFindLib(db, libId);
    fmErr('');
    try {
      if (action === 'save') {
        const out = await window.FileCraftBrowser.saveFolderFile(libId, db);
        if (db === L.db) await refreshLibraries();
        await refreshFilesModal();
        toast('Saved folder database file ' + (out.dbFile || '') + '.');
      } else if (action === 'rename') {
        if (!lib || !lib.dbFile) return;
        const input = window.prompt('New file name for the folder database:', lib.dbFile);
        if (input == null) return;
        const name = String(input).trim();
        if (!name) { fmErr('Type a file name.'); return; }
        const out = await window.FileCraftBrowser.renameFolderFile(libId, name, db);
        if (db === L.db) await refreshLibraries();
        await refreshFilesModal();
        toast('Renamed folder database file to ' + out.dbFile + '.');
      } else if (action === 'delete') {
        if (!window.confirm('Delete this folder database file from the folder? The source and its indexed files stay. This cannot be undone here; “Save file” can write a new one.')) return;
        await window.FileCraftBrowser.deleteFolderFile(libId, db);
        if (db === L.db) await refreshLibraries();
        await refreshFilesModal();
        toast('Deleted the folder database file.');
      } else if (action === 'load') {
        if (!window.confirm('Load this folder database file into the source? The current file list for this source is replaced by the file.')) return;
        const out = await window.FileCraftBrowser.loadFolderFile(libId, db);
        if (db === L.db) { await refreshAfterDbChange(); await loadDatabases(); }
        await refreshFilesModal();
        toast('Loaded folder database file (' + out.fileCount + ' files).');
      }
    } catch (e) { fmErr('Could not ' + action + ' folder file: ' + (e.message || e)); }
  }

  /* ---------- TreeSize-style analysis, snapshots and compare ---------- */
  async function loadSnapshots() {
    try { const d = await api('/api/snapshots'); L.anSnaps = d.snapshots || []; }
    catch (e) { L.anSnaps = []; }
  }
  async function loadAnalysis() {
    const token = ++L.loadToken;
    setMeta('Checking folder sizes…');
    renderCrumbs();
    const p = new URLSearchParams();
    const a = L.an;
    p.set('path', a.path || '');
    if (a.minMB !== '' && Number.isFinite(Number(a.minMB))) p.set('minSize', String(Math.round(Number(a.minMB) * 1048576)));
    if (a.maxMB !== '' && Number.isFinite(Number(a.maxMB))) p.set('maxSize', String(Math.round(Number(a.maxMB) * 1048576)));
    if (a.olderDays !== '' && Number.isFinite(Number(a.olderDays))) p.set('olderDays', String(Number(a.olderDays)));
    if (String(a.ext || '').trim()) p.set('ext', String(a.ext).trim());
    if (String(a.exclude || '').trim()) p.set('exclude', String(a.exclude).trim());
    try {
      const data = await api((L.activeId > 0 ? '/api/libraries/' + L.activeId + '/analysis?' : '/api/analysis?') + p.toString());
      if (token !== L.loadToken) return;
      L.analysis = data;
      await loadSnapshots();
      if (token !== L.loadToken) return;
      renderAnalysis();
    } catch (e) {
      if (token !== L.loadToken) return;
      showLoadError(e.message || String(e));
    }
  }
  function anBarRow(label, bytes, files, totalBytes) {
    const pct = totalBytes ? (bytes / totalBytes) * 100 : 0;
    return '<div class="fc-lib-an-row"><span class="lbl" title="' + esc(label) + '">' + esc(label) + '</span><span class="bar"><i style="width:' + Math.max(bytes ? 2 : 0, Math.round(pct)) + '%"></i></span><span class="val">' + fmtBytes(bytes) + ' · ' + pct.toFixed(1) + '% · ' + Number(files || 0).toLocaleString('en-US') + '</span></div>';
  }
  function compareHTML(c) {
    if (!c) return '';
    const s = c.summary || {};
    const delta = s.bytesDelta || 0;
    const cls = delta > 0 ? 'up' : delta < 0 ? 'down' : '';
    const deltaTxt = (delta > 0 ? '+' : delta < 0 ? '-' : '') + fmtBytes(Math.abs(delta));
    const list = (title, arr, fmt) => (arr && arr.length) ? '<details' + (arr.length <= 8 ? ' open' : '') + '><summary>' + esc(title) + ' (' + arr.length + ')</summary><ul>' + arr.map(fmt).join('') + '</ul></details>' : '';
    const nameOf = (x) => (x.library ? x.library + ' / ' : '') + x.relPath;
    return '<div class="fc-lib-cmp"><b>Compare "' + esc(c.from.name) + '" to "' + esc(c.to.name) + '"</b><br>' +
      'Files ' + s.fromFiles + ' → ' + s.toFiles + ' · Size ' + fmtBytes(s.fromBytes) + ' → ' + fmtBytes(s.toBytes) + ' · <span class="fc-lib-delta ' + (cls || '') + '">' + (delta > 0 ? '▲ ' : delta < 0 ? '▼ ' : '') + deltaTxt + '</span><br>' +
      'Added ' + s.addedCount + ' · Removed ' + s.removedCount + ' · Grew ' + s.grownCount + ' · Smaller ' + s.shrunkCount +
      list('Added files', c.added, (x) => '<li>' + esc(nameOf(x)) + ' · ' + fmtBytes(x.size) + '</li>') +
      list('Removed files', c.removed, (x) => '<li>' + esc(nameOf(x)) + ' · ' + fmtBytes(x.size) + '</li>') +
      list('Grew', c.grown, (x) => '<li>' + esc(nameOf(x)) + ' · ' + fmtBytes(x.from) + ' → ' + fmtBytes(x.to) + ' <span class="fc-lib-delta up">+' + fmtBytes(x.delta) + '</span></li>') +
      list('Smaller', c.shrunk, (x) => '<li>' + esc(nameOf(x)) + ' · ' + fmtBytes(x.from) + ' → ' + fmtBytes(x.to) + ' <span class="fc-lib-delta down">-' + fmtBytes(Math.abs(x.delta)) + '</span></li>') +
      (s.changedCount ? '' : '<br>No file changes between these snapshots.') + '</div>';
  }
  function renderAnalysis() {
    const a = L.analysis;
    if (!a) return;
    const totalBytes = a.totals.bytes || 0;
    setMeta(Number(a.totals.files).toLocaleString('en-US') + ' files · ' + fmtBytes(totalBytes) + ' · ' + Number(a.totals.folders).toLocaleString('en-US') + ' folders');
    $('fc-lib-crumbs').innerHTML = '';
    const html = [];
    const pathParts = String((a.treemap && a.treemap.path) || '').split('/').filter(Boolean);
    let crumbs = '<button class="btn sm" type="button" data-action="lib-an-path" data-path="">' + esc(a.scope.libraryName) + '</button>';
    pathParts.forEach((p, i) => { const acc = pathParts.slice(0, i + 1).join('/'); crumbs += ' / <button class="btn sm" type="button" data-action="lib-an-path" data-path="' + esc(acc) + '">' + esc(p) + '</button>'; });
    html.push('<div class="fc-lib-anhead"><div class="fc-lib-anpath">' + crumbs + '</div><div class="fc-lib-fileacts">' +
      '<button class="btn sm" type="button" data-action="lib-an-snap-save">Save snapshot</button>' +
      '<button class="btn sm" type="button" data-action="lib-an-report">Download HTML report</button></div></div>');
    const f = L.an;
    html.push('<div class="fc-lib-anfilters">' +
      '<label>Min size (MB)<input id="fc-lib-an-min" type="number" min="0" step="0.1" value="' + esc(f.minMB) + '"></label>' +
      '<label>Max size (MB)<input id="fc-lib-an-max" type="number" min="0" step="0.1" value="' + esc(f.maxMB) + '"></label>' +
      '<label>Older than (days)<input id="fc-lib-an-days" type="number" min="0" step="1" value="' + esc(f.olderDays) + '"></label>' +
      '<label>Extensions<input id="fc-lib-an-ext" class="wide" type="text" placeholder="txt, pdf" value="' + esc(f.ext) + '"></label>' +
      '<label>Exclude names<input id="fc-lib-an-excl" class="wide" type="text" placeholder="node_modules, *.tmp" value="' + esc(f.exclude) + '"></label>' +
      '<button class="btn sm primary" type="button" data-action="lib-an-apply">Apply</button>' +
      '<button class="btn sm" type="button" data-action="lib-an-clear">Clear</button></div>');
    html.push('<div class="fc-lib-stats">' +
      '<div class="fc-lib-stat"><b>' + fmtBytes(totalBytes) + '</b><small>size after filters in ' + esc(a.scope.libraryName) + '</small></div>' +
      '<div class="fc-lib-stat"><b>' + Number(a.totals.files).toLocaleString('en-US') + '</b><small>files · ' + Number(a.totals.folders).toLocaleString('en-US') + ' folders</small></div>' +
      '<div class="fc-lib-stat"><b>' + Number(a.totals.zeroByte).toLocaleString('en-US') + '</b><small>zero-byte file' + (Number(a.totals.zeroByte) === 1 ? '' : 's') + '</small></div></div>');
    html.push('<div class="fc-lib-h">Treemap</div>');
    const items = (a.treemap && a.treemap.items) || [];
    if (items.length) {
      html.push('<div class="fc-lib-treemap">' + items.map((it) => {
        const pct = totalBytes ? (it.size / totalBytes) * 100 : 0;
        const basis = Math.max(14, Math.min(100, pct));
        const bg = it.type === 'folder' ? '#8a5a1f' : it.type === 'other' ? '#6c6a60' : kindColor(it.kind);
        const act = it.type === 'folder' ? 'lib-an-path' : it.type === 'file' ? 'lib-an-open' : '';
        const attr = it.type === 'folder' ? ' data-path="' + esc(it.path) + '"' : it.type === 'file' ? ' data-id="' + Number(it.id) + '"' : '';
        const sub = it.type === 'folder' ? fmtBytes(it.size) + ' · ' + it.files + ' file' + (it.files === 1 ? '' : 's') + ' →' : it.type === 'file' ? fmtBytes(it.size) + ' · ' + esc(String(it.ext || it.kind || '').toUpperCase()) : fmtBytes(it.size);
        return '<button type="button" class="fc-lib-tile" style="flex: 0 1 calc(' + basis.toFixed(1) + '% - 4px); min-width: 108px; background:' + bg + '"' + (act ? ' data-action="' + act + '"' + attr : ' disabled') + ' title="' + esc(it.path || it.name) + '"><b>' + esc(it.name) + '</b><small>' + sub + '</small></button>';
      }).join('') + '</div>');
    } else html.push('<div class="fc-lib-empty">No folders or files at this level with these filters.</div>');
    html.push('<div class="fc-lib-h">Folder sizes</div>');
    if (a.folders.length) {
      html.push('<div class="fc-lib-antree">' + a.folders.map((fo) => {
        const pct = totalBytes ? (fo.size / totalBytes) * 100 : 0;
        return '<div class="fc-lib-antree-row" style="padding-left:' + ((fo.depth - 1) * 14) + 'px"><span class="ind">' + (fo.depth > 1 ? '└ ' : '') + '</span>' +
          '<button type="button" data-action="lib-an-path" data-path="' + esc(fo.relPath) + '" title="' + esc(fo.relPath) + '">' + esc(fo.name) + '</button>' +
          '<span class="bar"><i style="width:' + Math.max(fo.size ? 2 : 0, Math.round(pct)) + '%"></i></span>' +
          '<span class="val">' + fmtBytes(fo.size) + ' · ' + pct.toFixed(1) + '% · ' + fo.files + ' file' + (fo.files === 1 ? '' : 's') + '</span></div>';
      }).join('') + '</div>');
    } else html.push('<div class="fc-lib-empty">No subfolders here with these filters.</div>');
    html.push('<div class="fc-lib-an-grid"><div class="fc-lib-an-card"><h4>File types</h4>' +
      (a.types.length ? a.types.map((t) => anBarRow(t.label, t.bytes, t.files, totalBytes)).join('') : '<p class="fc-lib-hint">No files.</p>') + '</div>' +
      '<div class="fc-lib-an-card"><h4>File age</h4>' + a.ages.map((ag) => anBarRow(ag.label, ag.bytes, ag.files, totalBytes)).join('') + '</div></div>');
    html.push('<div class="fc-lib-h">Largest files</div>');
    if (a.largest.length) html.push(a.largest.map((r) => fileRowHTML(r, [], false)).join(''));
    else html.push('<div class="fc-lib-empty">No files yet.</div>');
    html.push('<div class="fc-lib-h">Oldest files</div>');
    if (a.oldest.length) html.push(a.oldest.map((r) => fileRowHTML(r, [], false)).join(''));
    else html.push('<div class="fc-lib-empty">No files with a date.</div>');
    html.push('<div class="fc-lib-snaps"><h4>Snapshots and compare</h4>' +
      '<p class="fc-lib-hint">A snapshot stores file names and sizes for ' + (L.activeId > 0 ? 'source "' + esc(a.scope.libraryName) + '"' : 'all sources') + '. Save one, scan again, then compare with Current.</p>');
    if (L.anSnaps.length) {
      html.push(L.anSnaps.map((s) => '<div class="fc-lib-snaprow"><div><b>' + esc(s.name) + '</b> · ' + esc(s.scope) + ' · ' + fmtDate(s.createdAt) + '<br><span class="fc-lib-hint">' + s.files + ' files · ' + fmtBytes(s.bytes) + '</span></div><button class="btn sm" type="button" data-action="lib-an-snap-del" data-id="' + s.id + '">Delete</button></div>').join(''));
    } else html.push('<p class="fc-lib-hint">No snapshots in this database yet.</p>');
    const prevC = L.anCompare;
    const fromVal = prevC && prevC.from ? String(prevC.from.id) : (L.anSnaps[0] ? String(L.anSnaps[0].id) : 'current');
    const toVal = prevC && prevC.to ? String(prevC.to.id) : 'current';
    const opts = (sel) => L.anSnaps.map((s) => '<option value="' + s.id + '"' + (String(s.id) === sel ? ' selected' : '') + '>' + esc(s.name) + ' · ' + esc(s.scope) + ' · ' + esc(fmtDate(s.createdAt)) + '</option>').join('') +
      '<option value="current"' + (sel === 'current' ? ' selected' : '') + '>Current ' + (L.activeId > 0 ? 'files in this source' : 'files in all sources') + '</option>';
    html.push('<div class="fc-lib-snapcmp"><label>From<select id="fc-lib-an-comp-from">' + opts(fromVal) + '</select></label>' +
      '<label>To<select id="fc-lib-an-comp-to">' + opts(toVal) + '</select></label>' +
      '<button class="btn sm" type="button" data-action="lib-an-compare"' + (L.anSnaps.length ? '' : ' disabled') + '>Compare</button></div>' +
      '<div id="fc-lib-an-compare">' + (L.anCompare ? compareHTML(L.anCompare) : '') + '</div></div>');
    $('fc-lib-body').innerHTML = html.join('');
    $('fc-lib-more').innerHTML = '';
  }
  async function analyzeSnapSave() {
    if (L.dbBusy) return;
    L.dbBusy = true;
    try {
      const name = 'Snapshot ' + new Date().toLocaleString();
      const out = await api('/api/snapshots', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, libraryId: L.activeId > 0 ? L.activeId : null }) });
      L.anSnaps = out.snapshots || [];
      L.anCompare = null;
      renderAnalysis();
      toast('Saved snapshot "' + out.snapshot.name + '" (' + out.snapshot.files + ' files).');
    } catch (e) { toast('Could not save snapshot: ' + (e.message || e)); }
    finally { L.dbBusy = false; }
  }
  async function analyzeSnapDelete(id) {
    if (!id || !window.confirm('Delete this snapshot?')) return;
    try {
      const out = await api('/api/snapshots/' + id, { method: 'DELETE' });
      L.anSnaps = out.snapshots || [];
      L.anCompare = null;
      renderAnalysis();
      toast('Snapshot deleted.');
    } catch (e) { toast('Could not delete snapshot: ' + (e.message || e)); }
  }
  async function analyzeCompare() {
    const from = $('fc-lib-an-comp-from') ? $('fc-lib-an-comp-from').value : '';
    const to = $('fc-lib-an-comp-to') ? $('fc-lib-an-comp-to').value : 'current';
    if (!from) return;
    try {
      const p = new URLSearchParams(); p.set('from', from); p.set('to', to);
      if (L.activeId > 0) p.set('library', String(L.activeId));
      const data = await api('/api/snapshots/compare?' + p.toString());
      L.anCompare = data;
      const el = $('fc-lib-an-compare'); if (el) el.innerHTML = compareHTML(data);
      toast('Compared snapshots.');
    } catch (e) { toast('Could not compare: ' + (e.message || e)); }
  }
  function analysisReportHTML() {
    const a = L.analysis;
    if (!a) return '';
    const table = (head, rows) => '<table><thead><tr>' + head.map((h) => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
    const foRows = a.folders.map((fo) => '<tr><td>' + esc(fo.relPath) + '</td><td>' + fmtBytes(fo.size) + '</td><td>' + fo.files + '</td></tr>');
    const typeRows = a.types.map((t) => '<tr><td>' + esc(t.label) + '</td><td>' + fmtBytes(t.bytes) + '</td><td>' + t.files + '</td><td>' + (t.share * 100).toFixed(1) + '%</td></tr>');
    const ageRows = a.ages.map((g) => '<tr><td>' + esc(g.label) + '</td><td>' + fmtBytes(g.bytes) + '</td><td>' + g.files + '</td><td>' + (g.share * 100).toFixed(1) + '%</td></tr>');
    const fileRows = (list) => list.map((r) => '<tr><td>' + esc(r.libraryName || '') + '</td><td>' + esc(r.relPath) + '</td><td>' + esc(kindLabel(r.kind)) + '</td><td>' + fmtBytes(r.size) + '</td><td>' + esc(fmtDate(r.mtimeMs)) + '</td></tr>');
    return '<!doctype html><html><head><meta charset="utf-8"><title>FileCraft space report</title><style>body{font:14px system-ui,sans-serif;margin:24px;color:#17212b}h1{font-size:22px}h2{font-size:15px;margin:20px 0 6px}table{border-collapse:collapse;width:100%;margin-bottom:10px}th,td{border:1px solid #d6cdb8;padding:4px 7px;text-align:left;font-size:12px}th{background:#f3efe4}.meta{color:#6c6a60;font-size:12px}</style></head><body>' +
      '<h1>FileCraft space report</h1><p class="meta">' + esc(a.scope.libraryName) + (a.treemap.path ? ' / ' + esc(a.treemap.path) : '') + ' · ' + new Date().toLocaleString() + '</p>' +
      '<p><b>' + fmtBytes(a.totals.bytes) + '</b> · ' + a.totals.files + ' files · ' + a.totals.folders + ' folders · ' + a.totals.zeroByte + ' zero-byte files</p>' +
      '<h2>Folders by size</h2>' + (foRows.length ? table(['Folder', 'Size', 'Files'], foRows) : '<p>No subfolders.</p>') +
      '<h2>File types</h2>' + table(['Type', 'Size', 'Files', 'Share'], typeRows) +
      '<h2>File age</h2>' + table(['Age', 'Size', 'Files', 'Share'], ageRows) +
      '<h2>Largest files</h2>' + table(['Source', 'Path', 'Kind', 'Size', 'Modified'], fileRows(a.largest)) +
      '<h2>Oldest files</h2>' + table(['Source', 'Path', 'Kind', 'Size', 'Modified'], fileRows(a.oldest)) +
      '</body></html>';
  }

  /* ---------- Build 33: tabs, Quick access, views, quick search, preview, compare ---------- */
  function parseSearchOps(raw) {
    let q = String(raw || '');
    let ext = '', kind = '';
    const kindKeys = KIND_FILTERS.map((k) => k[0]);
    q = q.replace(/(^|\s)ext[:=]([a-z0-9.+-]+)/gi, (m, a, b) => { ext = String(b).toLowerCase().replace(/^\./, '').slice(0, 12); return a; });
    q = q.replace(/(^|\s)kind[:=]([a-z-]+)/gi, (m, a, b) => { const k = String(b).toLowerCase(); if (kindKeys.indexOf(k) >= 0) kind = k; return a; });
    return { q: q.replace(/\s+/g, ' ').trim(), ext, kind };
  }
  function tabsKey() { return 'fc-lib-tabs:' + L.storeMode + ':' + (L.db || '_'); }
  function pinsKey() { return 'fc-lib-pins:' + L.storeMode + ':' + (L.db || '_'); }
  function newTabId() { return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function currentTab() { return L.tabs.find((t) => t.id === L.curTab) || null; }
  function tabLabel(t) {
    if (t.custom && t.label) return t.label;
    const lib = L.libs.find((l) => l.id === t.activeId);
    if (!lib) return 'All sources';
    return lib.name + (t.path ? ' / ' + t.path.split('/').filter(Boolean).pop() : '');
  }
  function saveTabs() { try { localStorage.setItem(L.tabsKey || tabsKey(), JSON.stringify({ tabs: L.tabs, curTab: L.curTab })); } catch (e) { /* ignore */ } }
  function validateTabs() {
    for (const t of L.tabs) {
      if (t.activeId > 0 && !L.libs.some((l) => l.id === t.activeId)) { t.activeId = 0; t.path = ''; }
      if (!t.activeId) { t.activeId = 0; t.path = ''; }
      if (['browse', 'search', 'analysis', 'storage', 'downloads'].indexOf(t.tab) < 0) t.tab = 'browse';
    }
  }
  function loadTabsFor(key) {
    L.tabsKey = key;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { saved = null; }
    if (saved && Array.isArray(saved.tabs) && saved.tabs.length) {
      L.tabs = saved.tabs.filter((t) => t && t.id).map((t) => ({
        id: String(t.id), activeId: Number(t.activeId) || 0, path: String(t.path || ''),
        tab: ['browse', 'search', 'analysis', 'storage', 'downloads'].indexOf(t.tab) >= 0 ? t.tab : 'browse',
        label: String(t.label || ''), custom: Boolean(t.custom), pinned: Boolean(t.pinned),
      }));
      L.curTab = L.tabs.some((t) => t.id === saved.curTab) ? saved.curTab : L.tabs[0].id;
    } else {
      L.tabs = [{ id: newTabId(), activeId: L.activeId || 0, path: L.path || '', tab: L.tab || 'browse', label: '', custom: false, pinned: false }];
      L.curTab = L.tabs[0].id;
    }
    validateTabs();
    const t = currentTab() || L.tabs[0];
    L.curTab = t.id; L.activeId = t.activeId || 0; L.path = t.path || ''; L.tab = t.tab || 'browse';
    saveTabs();
  }
  function syncTab() {
    const t = currentTab(); if (!t) return;
    t.activeId = L.activeId || 0; t.path = L.path || ''; t.tab = L.tab || 'browse';
    saveTabs();
  }
  function applyTabState(t) {
    L.activeId = t.activeId || 0; L.path = t.path || ''; L.tab = t.tab || 'browse';
    resetBrowseNav();
    L.crumbs = []; L.folders = []; L.browseFiles = []; L.rows = []; L.totalFiles = 0; L.total = 0; L.analysis = null; L.anCompare = null; L.storage = null; L.loading = false;
    L.loadToken++;
    if (L.tab !== 'downloads') stopDlPoll();
    L.sel.clear(); L.selTo = ''; hideCtx(); syncChecks(); updateSelBar();
    const lib = activeLib(); L.activeWasBusy = lib ? isBusy(lib) : false;
    renderSources(); renderSourceBar(); renderWorkTabs(); renderTabs(); renderCrumbs(); renderViewBtns();
  }
  function renderWorkTabs() {
    const el = $('fc-lib-worktabs'); if (!el) return;
    const tabs = L.tabs || [];
    el.innerHTML = tabs.map((t) => {
      const on = t.id === L.curTab;
      return '<div class="fc-lib-wtab' + (on ? ' on' : '') + '" draggable="true" data-tab-id="' + esc(t.id) + '">' +
        '<button type="button" class="fc-lib-wtab-main" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" data-action="lib-wtab" data-tab="' + esc(t.id) + '" title="' + esc(tabLabel(t)) + ' · double-click to rename"><span class="fc-lib-wtab-label">' + esc(tabLabel(t)) + '</span></button>' +
        '<button type="button" class="fc-lib-wtab-ico" data-action="lib-wtab-pin" data-tab="' + esc(t.id) + '" title="' + (t.pinned ? 'Unpin tab' : 'Pin tab') + '" aria-label="' + (t.pinned ? 'Unpin tab' : 'Pin tab') + '">' + (t.pinned ? '★' : '☆') + '</button>' +
        (t.pinned ? '' : '<button type="button" class="fc-lib-wtab-ico" data-action="lib-wtab-close" data-tab="' + esc(t.id) + '" title="Close tab" aria-label="Close tab">×</button>') +
        '</div>';
    }).join('') + '<button type="button" class="fc-lib-wtab-new" data-action="lib-wtab-new" title="Open a new tab">+ New tab</button>' +
      '<span class="fc-lib-wtab-hint">Alt+Space Quick search · Space Preview · Compare folders</span>';
  }
  async function switchTab(id) {
    if (!id || id === L.curTab) return;
    const t = L.tabs.find((x) => x.id === id); if (!t) return;
    syncTab();
    L.curTab = id; applyTabState(t); saveTabs();
    if (L.open) await loadActive();
    schedulePoll();
  }
  async function addTab() {
    syncTab();
    const baseId = L.activeId > 0 ? L.activeId : (L.libs[0] ? L.libs[0].id : 0);
    const t = { id: newTabId(), activeId: baseId, path: '', tab: baseId ? 'browse' : 'search', label: '', custom: false, pinned: false };
    L.tabs.push(t); L.curTab = t.id; saveTabs();
    applyTabState(t); renderWorkTabs();
    if (L.open) await loadActive();
    schedulePoll();
  }
  async function closeTab(id) {
    const t = L.tabs.find((x) => x.id === id); if (!t) return;
    if (L.tabs.length <= 1) { toast('Keep at least one tab open.'); return; }
    if (t.pinned) { toast('Unpin the tab before you close it.'); return; }
    const idx = L.tabs.indexOf(t);
    L.tabs.splice(idx, 1);
    if (L.curTab === id) {
      const nt = L.tabs[Math.min(idx, L.tabs.length - 1)];
      L.curTab = nt.id; saveTabs(); applyTabState(nt);
      if (L.open) await loadActive();
      schedulePoll();
    } else { saveTabs(); renderWorkTabs(); }
  }
  function togglePinTab(id) {
    const t = L.tabs.find((x) => x.id === id); if (!t) return;
    t.pinned = !t.pinned; saveTabs(); renderWorkTabs();
    toast(t.pinned ? 'Tab pinned. Unpin it to close it.' : 'Tab unpinned.');
  }
  function renameTab(id) {
    const t = L.tabs.find((x) => x.id === id); if (!t) return;
    const cur = tabLabel(t);
    const input = window.prompt('Name for this tab (leave empty to use the folder name):', t.custom ? t.label : '');
    if (input == null) return;
    const v = String(input).trim().slice(0, 40);
    t.custom = Boolean(v); t.label = v; saveTabs(); renderWorkTabs();
    toast(v ? 'Tab renamed to "' + v + '".' : 'Tab name follows the folder.');
  }
  function reorderTab(dragId, overId) {
    if (!dragId || !overId || dragId === overId) return;
    const from = L.tabs.findIndex((t) => t.id === dragId), to = L.tabs.findIndex((t) => t.id === overId);
    if (from < 0 || to < 0) return;
    const moved = L.tabs.splice(from, 1)[0];
    L.tabs.splice(to, 0, moved);
    saveTabs(); renderWorkTabs();
  }
  function loadPinsFor(key) {
    L.pinsKey = key;
    try { const a = JSON.parse(localStorage.getItem(key) || '[]'); L.pins = Array.isArray(a) ? a.filter((p) => p && p.libraryId && typeof p.path === 'string') : []; }
    catch (e) { L.pins = []; }
  }
  function savePins() { try { localStorage.setItem(L.pinsKey || pinsKey(), JSON.stringify(L.pins)); } catch (e) { /* ignore */ } }
  function renderPins() {
    const box = $('fc-lib-pins'); if (!box) return;
    const visible = L.pins.filter((p) => L.libs.some((l) => l.id === p.libraryId));
    const cnt = $('fc-lib-pins-count'); if (cnt) cnt.textContent = visible.length ? visible.length + ' pinned' : '';
    if (!visible.length) { box.innerHTML = '<p class="fc-lib-hint">No pinned folders yet. Open a folder and press Pin folder.</p>'; return; }
    box.innerHTML = visible.map((p) => {
      const lib = L.libs.find((l) => l.id === p.libraryId);
      return '<div class="fc-lib-pinrow"><button type="button" class="fc-lib-pin" data-action="lib-pin-open" data-id="' + esc(p.id) + '" title="Open pinned folder"><b>' + esc(p.name || lib.name) + '</b><small>' + esc((lib.name || '') + (p.path ? ' / ' + p.path : '')) + '</small></button>' +
        '<button type="button" class="fc-lib-pin-del" data-action="lib-pin-del" data-id="' + esc(p.id) + '" title="Remove pin" aria-label="Remove pin">×</button></div>';
    }).join('');
  }
  function pinCurrent() {
    if (!L.activeId) { toast('Pick a source first.'); return; }
    const lib = activeLib(); if (!lib) return;
    const path = L.tab === 'browse' ? (L.path || '') : '';
    if (L.pins.some((p) => p.libraryId === lib.id && p.path === path)) { toast('This folder is already pinned.'); return; }
    const name = lib.name + (path ? ' / ' + path.split('/').filter(Boolean).pop() : '');
    L.pins.unshift({ id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), libraryId: lib.id, path, name });
    savePins(); renderPins(); toast('Pinned "' + name + '".');
  }
  function delPin(id) { L.pins = L.pins.filter((x) => x.id !== id); savePins(); renderPins(); }
  async function openPin(id) {
    const p = L.pins.find((x) => x.id === id); if (!p) return;
    if (!L.libs.some((l) => l.id === p.libraryId)) { toast('That source is no longer in this database.'); return; }
    L.activeId = p.libraryId; L.path = p.path || ''; L.tab = 'browse';
    resetBrowseNav();
    L.sel.clear(); hideCtx(); syncChecks(); updateSelBar();
    syncTab(); renderSources(); renderSourceBar(); renderWorkTabs(); renderTabs();
    const lib = activeLib(); L.activeWasBusy = lib ? isBusy(lib) : false;
    await loadBrowse(L.path, true); schedulePoll();
  }
  function renderViewBtns() {
    document.querySelectorAll('[data-action="lib-view"]').forEach((b) => {
      const on = b.dataset.view === L.view;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function setView(v) {
    L.view = v === 'grid' ? 'grid' : 'list';
    try { localStorage.setItem('fc-lib-view', L.view); } catch (e) { /* ignore */ }
    renderViewBtns();
    if (L.open) loadActive();
  }
  function calcExpression(expr) {
    const s = String(expr || '').replace(/\s+/g, '');
    if (!s || !/\d/.test(s) || !/[+\-*/%^()]/.test(s) || !/^[0-9+\-*/%^().]+$/.test(s)) return null;
    let i = 0;
    const peek = () => s[i];
    function num() { const st = i; let dot = false; while (i < s.length && (/[0-9]/.test(s[i]) || (s[i] === '.' && !dot))) { if (s[i] === '.') dot = true; i++; } if (st === i) throw new Error('bad'); return Number(s.slice(st, i)); }
    function primary() {
      if (peek() === '(') { i++; const v = exprPart(); if (peek() !== ')') throw new Error('bad'); i++; return v; }
      if (peek() === '-' || peek() === '+') { const op = s[i++]; const v = primary(); return op === '-' ? -v : v; }
      return num();
    }
    function power() { let v = primary(); if (peek() === '^') { i++; const r = power(); v = Math.pow(v, r); } return v; }
    function term() { let v = power(); while (peek() === '*' || peek() === '/' || peek() === '%') { const op = s[i++]; const r = power(); v = op === '*' ? v * r : op === '/' ? v / r : v % r; } return v; }
    function exprPart() { let v = term(); while (peek() === '+' || peek() === '-') { const op = s[i++]; const r = term(); v = op === '+' ? v + r : v - r; } return v; }
    try { const v = exprPart(); if (i !== s.length || !Number.isFinite(v)) return null; return Number(v.toPrecision(12)); } catch (e) { return null; }
  }
  const PAL_CMDS = [
    { id: 'browse', label: 'Go to Browse', hint: 'Browse the current source folder' },
    { id: 'search', label: 'Go to Search', hint: 'Search names, folders and text' },
    { id: 'analysis', label: 'Go to Analysis', hint: 'Treemap, folder sizes, snapshots' },
    { id: 'storage', label: 'Go to Storage', hint: 'Largest files and duplicates' },
    { id: 'downloads', label: 'Go to Downloads', hint: 'Download files from HTTP links' },
    { id: 'files', label: 'Database files…', hint: 'Master DB and folder DB files' },
    { id: 'newtab', label: 'New tab', hint: 'Open another tab' },
    { id: 'pin', label: 'Pin current folder', hint: 'Add to Quick access' },
    { id: 'view', label: 'Toggle List / Grid view', hint: 'Switch the file view' },
    { id: 'compare', label: 'Compare folders…', hint: 'Compare left folder with another folder' },
    { id: 'preview', label: 'Preview a file', hint: 'Space-style quick preview' },
  ];
  function openPalette() {
    const m = $('fc-lib-palette'); if (!m) return;
    L.pal.open = true; m.hidden = false; L.pal.q = ''; L.pal.active = 0; L.pal.items = [];
    const inp = $('fc-lib-pal-q'); if (inp) inp.value = '';
    refreshPalette();
    setTimeout(() => { if (inp) inp.focus(); }, 20);
  }
  function closePalette() { const m = $('fc-lib-palette'); if (m) m.hidden = true; L.pal.open = false; L.pal.token++; }
  function renderPalette() {
    const list = $('fc-lib-pal-list'); if (!list) return;
    if (!L.pal.items.length) { list.innerHTML = '<p class="fc-lib-hint" style="padding:8px">No results. Try a file name, ext:pdf, kind:image, a source name, or 2+2*2.</p>'; return; }
    list.innerHTML = L.pal.items.map((it, i) => {
      const kind = it.type === 'calc' ? 'calc' : it.type === 'file' ? 'file' : it.type === 'source' ? 'source' : it.type === 'tab' ? 'tab' : 'go';
      return '<button type="button" role="option" aria-selected="' + (i === L.pal.active ? 'true' : 'false') + '" class="fc-lib-palitem' + (i === L.pal.active ? ' on' : '') + '" data-pal="' + i + '"><span class="kind' + (it.type === 'calc' ? ' calc' : '') + '">' + esc(kind) + '</span><b>' + esc(it.label) + '</b><small>' + esc(it.hint || '') + '</small></button>';
    }).join('');
  }
  async function refreshPalette() {
    const token = ++L.pal.token;
    const raw = String(L.pal.q || '').trim();
    const items = [];
    const calc = calcExpression(raw);
    const ops = parseSearchOps(raw);
    let searched = false;
    if (calc !== null) items.push({ type: 'calc', label: '= ' + String(calc), value: String(calc), hint: 'Press Enter to copy the result' });
    if (raw && calc === null) {
      searched = true;
      try {
        const p = new URLSearchParams(); p.set('q', ops.q); p.set('limit', '8'); p.set('sort', 'relevance');
        if (ops.ext) p.set('ext', ops.ext); if (ops.kind) p.set('kind', ops.kind);
        const d = await api('/api/search?' + p.toString());
        if (token !== L.pal.token) return;
        for (const r of d.rows || []) items.push({ type: 'file', id: r.id, label: r.name, hint: (r.libraryName ? r.libraryName + ' / ' : '') + r.relPath + ' · ' + fmtBytes(r.size) });
      } catch (e) { /* ignore */ }
    }
    const needle = raw.toLowerCase();
    if (calc === null) {
      for (const l of L.libs) if (!needle || l.name.toLowerCase().includes(needle)) items.push({ type: 'source', id: l.id, label: l.name, hint: 'Source · ' + Number(l.fileCount || 0) + ' files' });
      for (const t of L.tabs) {
        const lab = tabLabel(t);
        if (needle && t.id !== L.curTab && lab.toLowerCase().includes(needle)) items.push({ type: 'tab', id: t.id, label: lab, hint: 'Open tab' });
      }
      for (const c of PAL_CMDS) if (!needle || c.label.toLowerCase().includes(needle)) items.push({ type: 'cmd', id: c.id, label: c.label, hint: c.hint });
      if (!needle && !searched) { /* keep order: commands, sources, tabs */ }
    }
    if (token !== L.pal.token) return;
    L.pal.items = items.slice(0, 30);
    if (L.pal.active >= L.pal.items.length) L.pal.active = Math.max(0, L.pal.items.length - 1);
    renderPalette();
  }
  function previewRows() {
    if (L.tab === 'browse') return L.browseFiles || [];
    if (L.tab === 'search') return L.rows || [];
    if (L.tab === 'analysis' && L.analysis) return L.analysis.largest || [];
    if (L.tab === 'storage' && L.storage) return L.storage.largest || [];
    return [];
  }
  function previewRowsFor() {
    const cm = $('fc-lib-cmpmodal');
    if (cm && !cm.hidden && L.cmp) {
      const rows = [], seen = new Set();
      for (const r of L.cmp.rows) for (const x of [r.left, r.right]) if (x && !seen.has(Number(x.id))) { seen.add(Number(x.id)); rows.push(x); }
      return rows;
    }
    return previewRows();
  }
  async function runPaletteItem(it) {
    if (!it) return;
    if (it.type === 'calc') {
      const v = it.value;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(v).then(() => toast('Copied result ' + v + '.')).catch(() => toast('Result: ' + v));
      else toast('Result: ' + v);
      return;
    }
    closePalette();
    if (it.type === 'file') { openRow(Number(it.id)); return; }
    if (it.type === 'source') { selectLibrary(Number(it.id)); return; }
    if (it.type === 'tab') { switchTab(it.id); return; }
    if (it.type === 'cmd') { runPaletteCmd(it.id); return; }
  }
  function runPaletteCmd(id) {
    if (id === 'browse') { setTab('browse', true); return; }
    if (id === 'search') { setTab('search', true); return; }
    if (id === 'analysis') { setTab('analysis', true); return; }
    if (id === 'storage') { setTab('storage', true); return; }
    if (id === 'downloads') { setTab('downloads', true); return; }
    if (id === 'files') { openFilesModal(); return; }
    if (id === 'newtab') { addTab(); return; }
    if (id === 'pin') { pinCurrent(); return; }
    if (id === 'view') { setView(L.view === 'grid' ? 'list' : 'grid'); return; }
    if (id === 'compare') { openCompareModal(); return; }
    if (id === 'preview') { previewFirst(); return; }
  }
  function previewFirst() {
    const rows = previewRows();
    if (!rows.length) { toast('Open a folder or run a search first.'); return; }
    let pick = null;
    for (const r of rows) if (L.sel.has(selKey({ libraryId: r.libraryId, type: 'file', relPath: r.relPath }))) { pick = r; break; }
    if (!pick) pick = rows[0];
    openQuickPreview(Number(pick.id), rows);
  }
  function qpClose() {
    const m = $('fc-lib-qp'); if (m) m.hidden = true;
    if (L.qp.url) { try { URL.revokeObjectURL(L.qp.url); } catch (e) { /* ignore */ } }
    L.qp = { open: false, id: 0, rows: [], index: 0, url: '', token: L.qp.token + 1 };
  }
  function openPreviewFor(id) {
    const rows = previewRowsFor();
    if (!rows.length) { toast('Open a folder or run a search first.'); return; }
    openQuickPreview(Number(id), rows);
  }
  async function openQuickPreview(id, rows) {
    const m = $('fc-lib-qp'); if (!m) return;
    const list = rows && rows.length ? rows : previewRowsFor();
    const idx = list.findIndex((r) => Number(r.id) === Number(id));
    if (idx < 0) { toast('That file is not in the current file list.'); return; }
    if (L.qp.url) { try { URL.revokeObjectURL(L.qp.url); } catch (e) { /* ignore */ } }
    L.qp = { open: true, id: Number(id), rows: list, index: idx, url: '', token: L.qp.token + 1 };
    m.hidden = false;
    await loadQuickPreview();
  }
  async function qpStep(delta) {
    if (!L.qp.open || !L.qp.rows.length) return;
    const n = L.qp.rows.length; const idx = (L.qp.index + delta + n) % n;
    if (L.qp.url) { try { URL.revokeObjectURL(L.qp.url); } catch (e) { /* ignore */ } L.qp.url = ''; }
    L.qp.index = idx; L.qp.id = Number(L.qp.rows[idx].id); L.qp.token++;
    await loadQuickPreview();
  }
  async function loadQuickPreview() {
    const row = L.qp.rows[L.qp.index]; if (!row) return;
    const token = ++L.qp.token;
    const title = $('fc-lib-qp-title'), sub = $('fc-lib-qp-sub'), body = $('fc-lib-qp-body');
    if (title) title.textContent = row.name || 'Quick preview';
    if (sub) sub.textContent = [row.libraryName || '', row.relPath || ''].filter(Boolean).join(' / ') + ' · ' + (L.qp.index + 1) + ' of ' + L.qp.rows.length;
    if (body) body.innerHTML = '<div class="fc-lib-qpcard">Reading the file…</div>';
    try {
      const meta = await api('/api/files/' + row.id);
      let textOut = null;
      try { textOut = await api('/api/files/' + row.id + '/text'); } catch (e) { textOut = null; }
      if (token !== L.qp.token) return;
      let imgUrl = '';
      if (meta.kind === 'image' && Number(meta.size) <= 15 * 1024 * 1024) {
        try {
          let bytes;
          if (L.storeMode === 'browser' && window.FileCraftBrowser) bytes = await window.FileCraftBrowser.readFile(row.id, dbSlug());
          else { const res = await fetch(withDb('/api/files/' + row.id + '/raw')); if (!res.ok) throw new Error('raw'); bytes = new Uint8Array(await res.arrayBuffer()); }
          if (token !== L.qp.token) return;
          const blob = new Blob([bytes], { type: meta.mime || 'application/octet-stream' });
          imgUrl = URL.createObjectURL(blob); L.qp.url = imgUrl;
        } catch (e) { imgUrl = ''; }
      }
      const chips = [kindLabel(meta.kind), meta.ext ? '.' + meta.ext : '', fmtBytes(meta.size), fmtDate(meta.mtimeMs)].filter(Boolean);
      let html = '<div class="fc-lib-qpmeta">' + chips.map((c) => '<span>' + esc(c) + '</span>').join('') + '</div>';
      html += '<div class="fc-lib-qpcard"><b>' + esc(meta.name) + '</b><br>' + (meta.libraryName ? esc(meta.libraryName) + ' / ' : '') + esc(meta.relPath || '') + (meta.mime ? ' · ' + esc(meta.mime) : '') + (meta.sha256 ? '<br><code>SHA-256 ' + esc(String(meta.sha256).slice(0, 24)) + '…</code>' : '') + '</div>';
      if (imgUrl) html += '<img class="fc-lib-qpimg" alt="' + esc(meta.name) + '" src="' + imgUrl + '">';
      if (textOut && textOut.text) html += '<pre class="fc-lib-qptext">' + esc(String(textOut.text).slice(0, 6000)) + (textOut.text.length > 6000 ? '\n…' : '') + '</pre>';
      else if (meta.kind !== 'image') html += '<p class="fc-lib-hint" style="margin-top:8px">No text preview. Press Open in FileCraft for the full preview, hex and facts.</p>';
      if (body) body.innerHTML = html;
    } catch (e) {
      if (token === L.qp.token && body) body.innerHTML = '<div class="fc-lib-qpcard">Could not read the preview: ' + esc(e.message || String(e)) + '</div>';
    }
  }
  function qpOpenCurrent() { if (!L.qp.id) return; const id = L.qp.id; qpClose(); openRow(id); }
  function openCompareModal() {
    if (!L.activeId || !activeLib()) { toast('Pick a source first.'); return; }
    const m = $('fc-lib-cmpmodal'); if (!m) return;
    L.cmp = null;
    const lib = activeLib();
    if ($('fc-lib-cmp-left')) $('fc-lib-cmp-left').textContent = lib.name + (L.path ? ' / ' + L.path : ' (all folders)');
    const sel = $('fc-lib-cmp-src');
    if (sel) { sel.innerHTML = L.libs.map((l) => '<option value="' + l.id + '">' + esc(l.name) + '</option>').join(''); const other = L.libs.find((l) => l.id !== lib.id); sel.value = String((other || lib).id); }
    if ($('fc-lib-cmp-path')) $('fc-lib-cmp-path').value = '';
    if ($('fc-lib-cmp-body')) $('fc-lib-cmp-body').innerHTML = '<p class="fc-lib-hint">Pick the right source and folder, then press Compare. Files are matched by path under each folder. A time difference of 2 seconds or less counts as the same.</p>';
    const btn = document.querySelector('[data-action="lib-cmp-select"]'); if (btn) btn.disabled = true;
    m.hidden = false;
  }
  function closeCompareModal() { const m = $('fc-lib-cmpmodal'); if (m) m.hidden = true; }
  /* ---------- clean names in a linked browser folder (renames files on disk) ---------- */
  function splitFileExt(name) {
    const Names = window.FileCraftNames;
    if (Names && typeof Names.splitExtOf === 'function') { const sp = Names.splitExtOf(name); return [sp.stem, sp.ext]; }
    const dot = name.lastIndexOf('.');
    return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  }
  async function openLibCleanDialog() {
    const lib = activeLib(); if (!lib) return;
    if (L.storeMode !== 'browser' || !window.FileCraftNames) { toast('Clean names works with folder sources in this browser.'); return; }
    const m = $('fc-lib-cleanmodal'); if (!m) return;
    const Names = window.FileCraftNames;
    const canWords = !!(Names.canTranslate && Names.canTranslate());
    const prefs = loadCleanPrefs();
    const wantWords = prefs.mode === 'words' && canWords;
    const token = (L.clean ? L.clean.token : 0) + 1;
    L.clean = { token, libId: lib.id, libName: lib.name, mode: wantWords ? 'words' : 'letters', canWords, force: !!prefs.force, short: !!prefs.short, files: [], folders: [], plan: [], busy: false, zipEntries: 0, zipCount: 0, notes: [] };
    m.hidden = false;
    const title = $('fc-lib-clean-title'); if (title) title.textContent = 'Clean names in "' + lib.name + '"';
    const err = $('fc-lib-clean-err'); if (err) err.textContent = '';
    const sum = $('fc-lib-clean-sum'); if (sum) sum.textContent = '';
    const body = $('fc-lib-clean-body'); if (body) body.innerHTML = '<p class="fc-lib-hint">Reading file names…</p>';
    const letters = $('fc-lib-clean-letters'), words = $('fc-lib-clean-words'), wrap = $('fc-lib-clean-wordswrap'), note = $('fc-lib-clean-note');
    if (letters) letters.checked = !wantWords;
    if (words) { words.checked = wantWords; words.disabled = !canWords; if (wrap) wrap.classList.toggle('fc-off', !canWords); }
    const fwrap = $('fc-lib-clean-forcewrap'), forceEl = $('fc-lib-clean-force');
    if (forceEl) { forceEl.checked = canWords && !!prefs.force; forceEl.disabled = !canWords; }
    if (fwrap) fwrap.classList.toggle('fc-off', !canWords);
    const shortEl = $('fc-lib-clean-short');
    if (shortEl) { shortEl.checked = !!prefs.short; shortEl.disabled = false; }
    if (note) note.textContent = canWords ? 'English engine: ' + Names.engineLabel() + '.' : 'English words are off: this browser has no built-in translator and no engine is set up. Press Language AI… at the top to pick one, or use English letters.';
    const btn = document.querySelector('[data-action="lib-clean-run"]'); if (btn) { btn.disabled = true; btn.textContent = 'Rename files'; }
    try {
      const data = await api('/api/libraries/' + lib.id + '/names');
      if (!L.clean || L.clean.token !== token) return;
      L.clean.files = data.files || [];
      L.clean.folders = data.folders || [];
      await planLibClean();
    } catch (e) {
      if (L.clean && L.clean.token === token && body) body.innerHTML = '<div class="fc-lib-empty">Could not read the file names: ' + esc(e.message || String(e)) + '</div>';
    }
  }
  function closeLibClean() { const m = $('fc-lib-cleanmodal'); if (m) m.hidden = true; L.clean = null; }
  function rememberLibTicks() {
    const c = L.clean; if (!c) return;
    const cur = loadCleanPrefs().libTicks;
    const m = Object.assign({}, cur && typeof cur === 'object' ? cur : {});
    for (const r of c.plan || []) m[r.oldRel] = r.checked !== false;
    saveCleanPrefs({ libTicks: m });
  }
  async function planLibClean() {
    const c = L.clean; if (!c) return;
    const Names = window.FileCraftNames; if (!Names) return;
    const token = c.token;
    const nopts = c.short ? { short: true } : undefined;
    const savedMap = loadCleanPrefs().libTicks;
    const savedTicks = savedMap && typeof savedMap === 'object' ? savedMap : {};
    const savedTick = (key) => (Object.prototype.hasOwnProperty.call(savedTicks, key) ? !!savedTicks[key] : true);
    const body = $('fc-lib-clean-body');
    const words = c.mode === 'words' && c.canWords;
    const force = words && !!c.force;
    if (body) body.innerHTML = '<p class="fc-lib-hint">' + (words ? (force ? 'Translating file names, also names that look English…' : 'Translating file names…') : 'Reading file names…') + '</p>';
    const btn = document.querySelector('[data-action="lib-clean-run"]'); if (btn) { btn.disabled = true; btn.textContent = 'Rename files'; }
    /* Clean each folder and file name once, then plan the tree: folder names are shared by their
       contents, and a file and folder with the same new name in one folder get (2). */
    const cleanOne = async (name) => {
      let t = '', lim = 0, sh = false;
      if (words) { try { const info = await Names.englishNameInfo(name, null, Object.assign({ force: force }, nopts || {})); t = info.name; lim = info.limit || 0; sh = !!info.shortened; } catch (e) { t = ''; lim = 0; sh = false; } }
      if (!t) { const info = Names.cleanNameInfo(name, nopts); t = info.name; lim = info.limit || 0; sh = !!info.shortened; }
      return { name: t, shortened: sh, limit: lim };
    };
    const baseOf = (rel) => { const s = String(rel || ''); return s.slice(s.lastIndexOf('/') + 1); };
    const dirsList = (c.folders || []).filter((fd) => fd && fd.relPath);
    const filesList = c.files || [];
    const items = [];
    for (const fd of dirsList) {
      if (token !== c.token) return;
      const info = await cleanOne(String(fd.name || ''));
      items.push({ rel: fd.relPath, dir: true, name: info.name, shortened: info.shortened, limit: info.limit });
    }
    for (const f of filesList) {
      if (token !== c.token) return;
      const info = await cleanOne(String(f.name || ''));
      items.push({ rel: f.relPath, dir: false, name: info.name, shortened: info.shortened, limit: info.limit });
    }
    if (token !== c.token) return;
    const tp = typeof Names.planTree === 'function' ? Names.planTree(items, nopts) : items.map((it) => ({ oldRel: it.rel, newRel: it.rel, changed: false, shortened: it.shortened, limit: it.limit }));
    const rows = [];
    for (let i = 0; i < dirsList.length; i++) {
      const fd = dirsList[i], r = tp[i];
      const newBase = baseOf(r.newRel);
      if (newBase === String(fd.name || '')) continue;
      rows.push({ kind: 'folder', id: fd.id, oldRel: fd.relPath, newBase: newBase, newRel: fd.relPath, changedBase: true, checked: savedTick(fd.relPath), shortened: !!r.shortened, cutLimit: r.limit || 0 });
    }
    const fileRowByOld = new Map();
    for (let i = 0; i < filesList.length; i++) {
      const f = filesList[i], r = tp[dirsList.length + i];
      const newBase = baseOf(r.newRel);
      if (newBase === String(f.name || '')) continue;
      const row = { kind: 'file', id: f.id, oldRel: f.relPath, folderRel: f.folderRel || '', newBase: newBase, newRel: f.relPath, changedBase: true, checked: savedTick(f.relPath), shortened: !!r.shortened, cutLimit: r.limit || 0 };
      rows.push(row); fileRowByOld.set(f.relPath, row);
    }
    /* ZIP archives in this folder: new entry names inside each archive. */
    c.notes = []; c.zipEntries = 0; c.zipCount = 0;
    const zip = window.FileCraftZip;
    if (zip && typeof zip.read === 'function' && window.FileCraftBrowser && typeof window.FileCraftBrowser.readFile === 'function') {
      const rowByOld = fileRowByOld;
      const zipFiles = (c.files || []).filter((f) => /\.zip$/i.test(f.name || '')).sort((a, b) => a.relPath.localeCompare(b.relPath));
      let lockedN = 0, skippedN = 0, bigN = 0;
      for (const f of zipFiles) {
        if (token !== c.token) return;
        if (Number(f.size) > 512 * 1024 * 1024) { bigN++; continue; }
        let bytes, z;
        try { bytes = await window.FileCraftBrowser.readFile(f.id, dbSlug()); z = zip.read(bytes); }
        catch (e) { skippedN++; continue; }
        const entries = z.entries || [];
        if (!entries.length) continue;
        if (entries.some((e) => e.encrypted)) { lockedN++; continue; }
        const cands = [], limFlags = [];
        for (let i = 0; i < entries.length; i++) {
          if (token !== c.token) return;
          const dir = !!entries[i].dir || /\/$/.test(entries[i].name);
          let cn = '', lim = 0;
          if (words) { try { const info = await Names.englishPathInfo(entries[i].name, null, Object.assign({ force: force }, nopts || {})); cn = info.path; lim = info.limit || 0; } catch (e) { cn = ''; lim = 0; } }
          if (!cn) { const info = Names.cleanPathInfo(entries[i].name, nopts); cn = info.path; lim = info.limit || 0; }
          if (!cn) cn = 'file';
          if (dir && !/\/$/.test(cn)) cn += '/';
          cands.push(cn); limFlags.push(lim);
        }
        const pp = Names.planPaths(cands, nopts);
        const changes = [];
        for (let i = 0; i < entries.length; i++) {
          if (pp[i].newName === entries[i].name) continue;
          const lim = limFlags[i] || pp[i].limit || 0;
          changes.push({ oldName: entries[i].name, newName: pp[i].newName, shortened: lim > 0, limit: lim });
        }
        if (!changes.length) continue;
        c.zipEntries += changes.length; c.zipCount++;
        const have = rowByOld.get(f.relPath);
        if (have) have.entries = changes;
        else {
          const row = { kind: 'file', id: f.id, oldRel: f.relPath, folderRel: f.folderRel || '', newBase: String(f.name || ''), newRel: f.relPath, changedBase: false, entries: changes, checked: savedTick(f.relPath) };
          rows.push(row); rowByOld.set(f.relPath, row);
        }
      }
      if (token !== c.token) return;
      if (lockedN) c.notes.push(lockedN + ' password-protected ZIP archive' + (lockedN === 1 ? ' keeps its' : 's keep their') + ' entry names.');
      if (skippedN) c.notes.push(skippedN + ' ZIP archive' + (skippedN === 1 ? ' could not be read' : 's could not be read') + '. Allow access to the folder and press Rescan, then try again.');
      if (bigN) c.notes.push(bigN + ' ZIP archive' + (bigN === 1 ? ' is' : 's are') + ' larger than 512 MB and ' + (bigN === 1 ? 'keeps its' : 'keep their') + ' entry names.');
    }
    if (token !== c.token) return;
    rows.sort((a, b) => a.oldRel.localeCompare(b.oldRel) || (a.kind === 'folder' ? -1 : 1));
    c.plan = rows;
    recalcLibClean();
    renderLibClean();
  }
  /* New paths follow the ticks: a ticked folder row changes its name, an unticked one keeps it.
     A file inside a renamed folder moves with the folder. */
  function recalcLibClean() {
    const c = L.clean; if (!c) return;
    const dirRows = new Map();
    for (const r of c.plan || []) if (r.kind === 'folder') dirRows.set(r.oldRel, r);
    const baseOf = (rel) => { const s = String(rel || ''); return s.slice(s.lastIndexOf('/') + 1); };
    const effDir = (oldRel, depth) => {
      if (!oldRel) return '';
      if (depth > 40) return oldRel;
      const slash = oldRel.lastIndexOf('/');
      const parentOld = slash >= 0 ? oldRel.slice(0, slash) : '';
      const base = baseOf(oldRel);
      const r = dirRows.get(oldRel);
      const name = (r && r.checked !== false) ? r.newBase : base;
      const pn = effDir(parentOld, depth + 1);
      return pn ? pn + '/' + name : name;
    };
    for (const r of c.plan || []) {
      if (r.kind === 'folder') {
        /* The row shows its planned new name (dim when unticked); children follow the ticks. */
        const slash = r.oldRel.lastIndexOf('/');
        const pn = effDir(slash >= 0 ? r.oldRel.slice(0, slash) : '', 0);
        r.newRel = pn ? pn + '/' + r.newBase : r.newBase;
      } else {
        const pn = effDir(r.folderRel || '', 0);
        const base = (r.checked !== false && r.changedBase) ? r.newBase : baseOf(r.oldRel);
        r.newRel = pn ? pn + '/' + base : base;
      }
    }
  }
  function renderLibClean() {
    const c = L.clean; if (!c) return;
    const body = $('fc-lib-clean-body'); if (!body) return;
    recalcLibClean();
    const rows = (c.plan || []).filter((r) => r.kind === 'folder' ? r.newRel !== r.oldRel : (r.newRel !== r.oldRel || (r.entries && r.entries.length)));
    c.shown = rows;
    const total = (c.files || []).length + (c.folders || []).length;
    const baseOf = (rel) => { const s = String(rel || ''); return s.slice(s.lastIndexOf('/') + 1); };
    const picked = rows.filter((r) => r.checked !== false);
    const folderRows = picked.filter((r) => r.kind === 'folder' && r.newRel !== r.oldRel);
    const nameRows = picked.filter((r) => r.kind !== 'folder' && baseOf(r.newRel) !== baseOf(r.oldRel));
    const zipRows = picked.filter((r) => r.entries && r.entries.length);
    const zipEntries = zipRows.reduce((s, r) => s + r.entries.length, 0);
    const actRows = picked.filter((r) => r.kind === 'folder' ? r.newRel !== r.oldRel : (baseOf(r.newRel) !== baseOf(r.oldRel) || (r.entries && r.entries.length)));
    const sum = $('fc-lib-clean-sum');
    if (sum) {
      const bits = [];
      if (folderRows.length) bits.push(folderRows.length + ' folder name' + (folderRows.length === 1 ? '' : 's') + ' will change in the folder on disk');
      if (nameRows.length) bits.push(nameRows.length + ' file name' + (nameRows.length === 1 ? '' : 's') + ' will change in the folder on disk');
      if (zipRows.length) bits.push(zipEntries + ' name' + (zipEntries === 1 ? '' : 's') + ' inside ' + zipRows.length + ' ZIP archive' + (zipRows.length === 1 ? '' : 's') + ' will change');
      let txt;
      if (!rows.length) txt = total ? 'All ' + total + ' names are already clean.' : 'This source has no files or folders.';
      else if (!picked.length) txt = 'No ticked names change. Tick a name in the table above to rename it.';
      else txt = (bits.length ? bits.join(', and ') + '.' : 'No ticked names change.') + ' ' + actRows.length + ' of ' + rows.length + ' name' + (rows.length === 1 ? '' : 's') + ' ' + (actRows.length === 1 ? 'is' : 'are') + ' ticked.';
      if (c.notes && c.notes.length) txt += ' ' + c.notes.join(' ');
      if (picked.length && bits.length && window.FileCraftUndo) txt += ' ' + window.FileCraftUndo.note() + (zipRows.length ? ' ZIP archives over ' + Math.round(window.FileCraftUndo.ZIP_BACKUP_MAX / 1048576) + ' MB get their old names back, but not byte-for-byte.' : '');
      sum.textContent = txt;
    }
    const btn = document.querySelector('[data-action="lib-clean-run"]');
    if (btn) {
      const nf = folderRows.length, nfiles = actRows.length - nf;
      btn.disabled = !actRows.length || c.busy;
      btn.textContent = !actRows.length ? 'Rename files' : (nf && nfiles ? 'Rename ' + nf + ' folder' + (nf === 1 ? '' : 's') + ' and ' + nfiles + ' file' + (nfiles === 1 ? '' : 's') : (nf ? 'Rename ' + nf + ' folder' + (nf === 1 ? '' : 's') : 'Rename ' + nfiles + ' file' + (nfiles === 1 ? '' : 's')));
    }
    if (!rows.length) { body.innerHTML = '<div class="fc-lib-empty">' + (total ? 'All names in this source are already clean: English letters and no unsafe characters.' : 'This source has no files or folders to rename.') + '</div>'; return; }
    const shown = rows.slice(0, 200);
    const dis = c.busy ? ' disabled' : '';
    const ticked = rows.filter((r) => r.checked !== false).length;
    const maxLen = (window.FileCraftNames && window.FileCraftNames.MAX_LEN) || 120;
    const saveLen = (window.FileCraftNames && window.FileCraftNames.SAVE_MAX_LEN) || 255;
    const cutNote = (lim) => '<span class="fc-clean-cut"> — shortened to fit the ' + (lim || maxLen) + '-character ' + ((lim && lim === saveLen) ? 'save limit' : 'limit') + '</span>';
    let html = '<table class="fc-clean-table fc-clean-root"><thead><tr><th class="fc-clean-pick"><input type="checkbox" id="fc-lib-clean-all"' + (ticked > 0 && ticked === rows.length ? ' checked' : '') + dis + ' title="Tick or untick all names" aria-label="Select all names"></th><th>Old name</th><th></th><th>New name</th></tr></thead><tbody>';
    for (let i = 0; i < shown.length; i++) {
      const r = shown[i];
      const on = r.checked !== false;
      const dir = r.kind === 'folder';
      html += '<tr class="fc-clean-row' + (on ? '' : ' fc-off') + '"><td class="fc-clean-pick"><input type="checkbox" data-lib-tick="' + i + '"' + (on ? ' checked' : '') + dis + ' title="Tick to rename this item." aria-label="Select ' + esc(r.oldRel) + '"></td><td>' + esc(r.oldRel) + (dir ? '/' : '') + '</td><td class="fc-clean-arrow" aria-hidden="true">→</td><td>' + esc(r.newRel) + (dir ? '/' : '') + (r.newRel !== r.oldRel && r.shortened ? cutNote(r.cutLimit) : '') + '</td></tr>';
      if (on && r.entries && r.entries.length) {
        const es = r.entries.slice(0, 12);
        for (const en of es) html += '<tr class="fc-clean-sub"><td></td><td></td><td class="fc-clean-arrow" aria-hidden="true">›</td><td>' + esc(en.oldName) + ' → ' + esc(en.newName) + (en.shortened ? cutNote(en.limit) : '') + '</td></tr>';
        if (r.entries.length > es.length) html += '<tr class="fc-clean-sub"><td></td><td></td><td></td><td>…and ' + (r.entries.length - es.length) + ' more inside this archive</td></tr>';
      }
    }
    html += '</tbody></table>';
    if (rows.length > shown.length) html += '<p class="fc-lib-hint">Showing the first ' + shown.length + ' of ' + rows.length + ' names. The tick-all box covers all of them.</p>';
    body.innerHTML = html;
    const all = $('fc-lib-clean-all');
    if (all) { all.checked = ticked > 0 && ticked === rows.length; all.indeterminate = ticked > 0 && ticked < rows.length; }
  }
  async function runLibClean() {
    const c = L.clean; if (!c || c.busy) return;
    recalcLibClean();
    const baseOf = (rel) => { const s = String(rel || ''); return s.slice(s.lastIndexOf('/') + 1); };
    const rows = (c.plan || []).filter((r) => r.checked !== false).filter((r) => r.kind === 'folder' ? r.newRel !== r.oldRel : (baseOf(r.newRel) !== baseOf(r.oldRel) || (r.entries && r.entries.length)));
    if (!rows.length) return;
    const err = $('fc-lib-clean-err'); if (err) err.textContent = '';
    c.busy = true;
    const btn = document.querySelector('[data-action="lib-clean-run"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Renaming…'; }
    try {
      const res = await api('/api/libraries/' + c.libId + '/clean-names', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pairs: rows.map((r) => ({ kind: r.kind === 'folder' ? 'folder' : 'file', oldRel: r.oldRel, newRel: r.newRel, entries: r.entries && r.entries.length ? r.entries : undefined })) }) });
      const name = c.libName, errors = res.errors || [];
      closeLibClean();
      L.activeWasBusy = false;
      await refreshLibraries();
      await loadActive();
      const fr = Number(res.foldersRenamed) || 0, nameChanged = Number(res.nameChanged) || 0, entriesRenamed = Number(res.entriesRenamed) || 0, zipCount = Number(res.zipCount) || 0;
      const bits = [];
      if (fr) bits.push(fr + ' folder' + (fr === 1 ? '' : 's'));
      if (nameChanged) bits.push(nameChanged + ' file' + (nameChanged === 1 ? '' : 's'));
      let msg = bits.length
        ? 'Renamed ' + bits.join(' and ') + ' in ' + name + '.'
        : (zipCount ? 'Rewrote ' + zipCount + ' ZIP archive' + (zipCount === 1 ? '' : 's') + ' in ' + name + '.' : 'No names changed in ' + name + '.');
      if (entriesRenamed) msg += ' Changed ' + entriesRenamed + ' name' + (entriesRenamed === 1 ? '' : 's') + ' inside the archives.';
      if (errors.length) msg += ' ' + errors.length + ' not changed: ' + errors[0];
      if (res.undoId) msg += res.undoSaved ? ' To undo: Undo history (top bar).' : ' To undo: Undo history, before you reload this page.';
      toast(msg);
    } catch (e) {
      c.busy = false;
      if (err) err.textContent = e.message || String(e);
      renderLibClean();
    }
  }
  async function fetchLibFiles(libId, folderPath, token) {
    const raw = String(folderPath || '').replace(/^\/+|\/+$/g, '');
    const prefix = raw ? raw + '/' : '';
    const out = []; let offset = 0, total = 1, guard = 0;
    while (out.length < total && guard < 100) {
      guard++;
      const p = new URLSearchParams(); p.set('q', ''); p.set('library', String(libId)); p.set('sort', 'name'); p.set('limit', '100'); p.set('offset', String(offset));
      const d = await api('/api/search?' + p.toString());
      if (token !== L.cmpToken) return out;
      total = d.total || 0;
      const batch = d.rows || [];
      if (!batch.length) break;
      for (const r of batch) { const rel = String(r.relPath || ''); if (!raw || rel === raw || rel.startsWith(prefix)) out.push(r); }
      offset += batch.length;
    }
    return out;
  }
  async function runCompare() {
    const libL = activeLib(); if (!libL) { toast('Pick a source first.'); return; }
    const rSel = $('fc-lib-cmp-src'); const libR = L.libs.find((l) => String(l.id) === (rSel ? rSel.value : ''));
    if (!libR) { toast('Pick a right source.'); return; }
    const pathL = L.path || ''; const pathR = ($('fc-lib-cmp-path') ? $('fc-lib-cmp-path').value : '').trim().replace(/^\/+|\/+$/g, '');
    const token = ++L.cmpToken; const body = $('fc-lib-cmp-body');
    if (body) body.innerHTML = '<p class="fc-lib-hint">Comparing files…</p>';
    try {
      const [a, b] = await Promise.all([fetchLibFiles(libL.id, pathL, token), fetchLibFiles(libR.id, pathR, token)]);
      if (token !== L.cmpToken) return;
      const prefL = pathL ? pathL + '/' : '', prefR = pathR ? pathR + '/' : '';
      const mapA = new Map(a.map((r) => [String(r.relPath).slice(prefL.length), r]));
      const mapB = new Map(b.map((r) => [String(r.relPath).slice(prefR.length), r]));
      const keys = Array.from(new Set([...mapA.keys(), ...mapB.keys()])).sort((x, y) => x.localeCompare(y));
      const rows = [];
      for (const k of keys) {
        const A = mapA.get(k) || null, B = mapB.get(k) || null;
        let status = 'same';
        if (A && !B) status = 'left'; else if (!A && B) status = 'right';
        else if (A && B) { const dt = Math.abs((A.mtimeMs || 0) - (B.mtimeMs || 0)); if (Number(A.size) !== Number(B.size) || dt > 2000) status = 'diff'; }
        rows.push({ key: k, status, left: A, right: B });
      }
      const order = { diff: 0, left: 1, right: 2, same: 3 };
      rows.sort((x, y) => order[x.status] - order[y.status] || x.key.localeCompare(y.key));
      const counts = { same: 0, diff: 0, left: 0, right: 0 }; rows.forEach((r) => { counts[r.status]++; });
      L.cmp = { rows, counts, libL, libR, pathL, pathR };
      renderCompare();
      const btn = document.querySelector('[data-action="lib-cmp-select"]'); if (btn) btn.disabled = !(counts.diff + counts.left);
    } catch (e) { if (token === L.cmpToken && body) body.innerHTML = '<div class="fc-lib-empty">Could not compare: ' + esc(e.message || String(e)) + '</div>'; }
  }
  function renderCompare() {
    const c = L.cmp; const body = $('fc-lib-cmp-body'); if (!c || !body) return;
    const labels = { diff: 'different', left: 'left only', right: 'right only', same: 'same' };
    let html = '<div class="fc-lib-cmpstats"><span><b>' + c.rows.length + '</b> files</span><span>Different ' + c.counts.diff + '</span><span>Left only ' + c.counts.left + '</span><span>Right only ' + c.counts.right + '</span><span>Same ' + c.counts.same + '</span></div>';
    if (!c.rows.length) { body.innerHTML = html + '<div class="fc-lib-empty">No files in these folders.</div>'; return; }
    const shown = c.rows.slice(0, 300);
    html += shown.map((r) => {
      const nm = r.left ? r.left.name : r.right.name;
      const sides = [];
      if (r.left) sides.push('Left ' + fmtBytes(r.left.size) + ' · ' + esc(fmtDate(r.left.mtimeMs)));
      if (r.right) sides.push('Right ' + fmtBytes(r.right.size) + ' · ' + esc(fmtDate(r.right.mtimeMs)));
      return '<div class="fc-lib-cmprow"><span class="fc-lib-cmpstatus ' + r.status + '">' + labels[r.status] + '</span><div class="path"><b>' + esc(nm) + '</b><small>' + esc(r.key) + '</small></div><span class="sides">' + sides.join(' — ') + '</span><div class="fc-lib-fileacts">' +
        (r.left ? '<button class="btn sm" type="button" data-action="lib-open" data-id="' + r.left.id + '">Open left</button><button class="btn sm" type="button" data-action="lib-qp" data-id="' + r.left.id + '">Preview</button>' : '') +
        (r.right && !r.left ? '<button class="btn sm" type="button" data-action="lib-open" data-id="' + r.right.id + '">Open right</button>' : '') + '</div></div>';
    }).join('');
    if (c.rows.length > shown.length) html += '<p class="fc-lib-hint">Showing the first ' + shown.length + ' of ' + c.rows.length + '. Narrow the folder path to see fewer.</p>';
    body.innerHTML = html;
  }
  function compareSelectLeft() {
    const c = L.cmp; if (!c) return;
    let n = 0;
    for (const r of c.rows) {
      if ((r.status === 'left' || r.status === 'diff') && r.left) {
        const it = { libraryId: Number(r.left.libraryId), type: 'file', relPath: r.left.relPath };
        L.sel.set(selKey(it), it); n++;
      }
    }
    syncChecks(); updateSelBar(); closeCompareModal();
    toast('Selected ' + n + ' left file' + (n === 1 ? '' : 's') + ' that differ. Use Store above, or right-click, to copy them to another database.');
  }

  /* ---------- browse ---------- */
  function browseMatch(x) {
    const q = String(L.fq || '').trim().toLowerCase();
    if (!q) return true;
    return String(x.name || '').toLowerCase().indexOf(q) >= 0 || String(x.relPath || '').toLowerCase().indexOf(q) >= 0;
  }
  function shownBrowseFolders() { return (L.folders || []).filter(browseMatch); }
  function shownBrowseFiles() { return (L.browseFiles || []).filter(browseMatch); }
  function shownBrowseItems() {
    const lib = activeLib(); if (!lib) return [];
    const out = [];
    for (const f of shownBrowseFolders()) out.push({ libraryId: lib.id, type: 'folder', relPath: f.relPath });
    for (const r of shownBrowseFiles()) if (r.libraryId != null) out.push({ libraryId: r.libraryId, type: 'file', relPath: r.relPath });
    return out;
  }
  function selectAllShown() {
    const items = shownBrowseItems();
    if (!items.length) { toast('There are no files or folders to select here.'); return; }
    for (const it of items) L.sel.set(selKey(it), it);
    syncChecks(); updateSelBar();
  }
  function resetBrowseNav() { L.hist = []; L.hi = -1; L.fq = ''; }
  function navBack() { if (L.hi > 0) { L.hi--; loadBrowse(L.hist[L.hi], true, { fromHistory: true }); } }
  function navFwd() { if (L.hi >= 0 && L.hi < L.hist.length - 1) { L.hi++; loadBrowse(L.hist[L.hi], true, { fromHistory: true }); } }
  function navUp() {
    if (!L.path) return;
    const p = String(L.path);
    loadBrowse(p.indexOf('/') >= 0 ? p.slice(0, p.lastIndexOf('/')) : '', true);
  }
  function setBrowseSort(v) {
    if (!BROWSE_SORTS.some((s) => s[0] === v)) v = 'name';
    if (v === L.bsort) { renderBrowse(); return; }
    L.bsort = v;
    try { localStorage.setItem('fc-lib-bsort', v); } catch (e) { /* ignore */ }
    loadBrowse(L.path, true);
  }
  async function loadBrowse(path, reset, opts) {
    const lib = activeLib();
    if (!lib) { showNoSource(); return; }
    const options = opts || {};
    const token = ++L.loadToken;
    const offset = reset ? 0 : L.browseFiles.length;
    const target = reset ? String(path || '') : L.path;
    if (reset) {
      if (String(L.path || '') !== target) L.fq = '';
      L.path = target; L.loading = true;
    }
    const params = new URLSearchParams();
    params.set('path', target); params.set('limit', String(BROWSE_LIMIT)); params.set('offset', String(offset));
    params.set('sort', L.bsort || 'name');
    try {
      const data = await api('/api/libraries/' + lib.id + '/browse?' + params.toString());
      if (token !== L.loadToken) return;
      L.crumbs = data.crumbs || [];
      L.folders = data.folders || [];
      L.totalFiles = data.totalFiles || 0;
      L.browseFiles = reset ? (data.files || []) : L.browseFiles.concat(data.files || []);
      L.path = data.path || '';
      if (reset && !options.fromHistory) {
        if (L.hi < 0 || L.hist[L.hi] !== L.path) { L.hist = L.hist.slice(0, L.hi + 1); L.hist.push(L.path); L.hi = L.hist.length - 1; }
      }
      syncTab(); renderWorkTabs(); renderCrumbs(); renderBrowse();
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
    const lib = activeLib();
    if (!lib) { showNoSource(); return; }
    const q = String(L.fq || '').trim();
    const folders = shownBrowseFolders();
    const files = shownBrowseFiles();
    const totalShown = folders.length + files.length;
    const totalHere = (L.folders ? L.folders.length : 0) + (L.browseFiles ? L.browseFiles.length : 0);
    let meta = L.browseFiles.length + ' of ' + L.totalFiles + ' file' + (L.totalFiles === 1 ? '' : 's') + ' shown · ' + L.folders.length + ' folder' + (L.folders.length === 1 ? '' : 's');
    if (q) meta += ' · filter "' + q + '": ' + totalShown + ' of ' + totalHere + ' shown';
    setMeta(meta);
    const emptyMsg = q ? 'No files or folders in this folder match "' + esc(q) + '".' : 'This folder is empty.';
    if (L.view === 'grid') {
      const cards = [];
      for (const f of folders) cards.push(folderGridHTML(lib, f));
      for (const r of files) cards.push(fileGridHTML(r, [], false));
      $('fc-lib-body').innerHTML = cards.length ? '<div class="fc-lib-grid">' + cards.join('') + '</div>' : '<div class="fc-lib-empty">' + emptyMsg + '</div>';
    } else {
      const html = [];
      for (const f of folders) html.push(folderRowHTML(lib, f));
      for (const r of files) html.push(fileRowHTML(r, [], false));
      $('fc-lib-body').innerHTML = html.length ? html.join('') : '<div class="fc-lib-empty">' + emptyMsg + '</div>';
    }
    $('fc-lib-more').innerHTML = L.browseFiles.length < L.totalFiles
      ? '<button class="btn sm" type="button" data-action="lib-browse-more">Load more files (' + (L.totalFiles - L.browseFiles.length) + ' left)</button>'
      : '';
  }

  /* ---------- search ---------- */
  async function loadSearch(reset) {
    const token = ++L.loadToken;
    const offset = reset ? 0 : L.rows.length;
    const ops = parseSearchOps(L.q);
    const params = new URLSearchParams();
    params.set('q', ops.q); params.set('mode', L.mode); params.set('sort', L.sort); params.set('limit', String(SEARCH_LIMIT)); params.set('offset', String(offset));
    const kindEff = ops.kind || L.kind;
    if (kindEff) params.set('kind', kindEff);
    if (ops.ext) params.set('ext', ops.ext);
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
    const ops = parseSearchOps(L.q);
    const tokens = ops.q ? tokensFor(ops.q) : [];
    const html = L.rows.map((r) => fileRowHTML(r, tokens, true));
    if (!html.length) {
      if (!L.libs.length) {
        const nm = currentDbName();
        const dbTxt = nm ? '<b>"' + esc(nm) + '"</b>' : 'this database';
        showEmpty('<b>No files yet in ' + dbTxt + '.</b> ' + (L.storeMode === 'browser' ? 'Add a folder or single files to this database, then open, preview and search them here.' : 'Add a folder or files on the left, then open, preview and search them here.') + addSourceButtonsHTML());
        return;
      }
      if (L.q) showEmpty('No files match <b>' + esc(L.q) + '</b> in ' + esc(scope) + '. Try fewer words, All words, or another source.');
      else showEmpty('This source has no files yet. Scan it again, or add another source.');
    } else if (L.view === 'grid') {
      $('fc-lib-body').innerHTML = '<div class="fc-lib-grid">' + L.rows.map((r) => fileGridHTML(r, tokens, true)).join('') + '</div>';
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

  /* ---------- Build 34: downloads manager (local server) ---------- */
  const DL_STATUS = { queued: 'Queued', downloading: 'Downloading', paused: 'Paused', complete: 'Complete', error: 'Error', cancelled: 'Cancelled' };
  function stopDlPoll() { if (L.dl) { clearTimeout(L.dl.timer); L.dl.timer = 0; } }
  function fmtEta(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (s < 60) return s + ' s';
    if (s < 3600) return Math.floor(s / 60) + ' min ' + (s % 60) + ' s';
    return Math.floor(s / 3600) + ' h ' + Math.floor((s % 3600) / 60) + ' min';
  }
  function dlReadForm() {
    const val = (id) => { const el = $(id); return el ? el.value : ''; };
    if ($('fc-dl-url')) {
      L.dl.form.url = val('fc-dl-url');
      L.dl.form.filename = val('fc-dl-name');
      L.dl.form.sha256 = val('fc-dl-sha');
    }
    if ($('fc-dl-target')) L.dl.form.target = val('fc-dl-target');
  }
  function dlMetaText() {
    const items = L.dl.items || [];
    const active = items.filter((d) => d.status === 'downloading' || d.status === 'queued').length;
    return 'Downloads · ' + items.length + ' item' + (items.length === 1 ? '' : 's') + (active ? ' · ' + active + ' active' : '');
  }
  function dlBrowserHTML() {
    return '<div class="fc-lib-empty"><b>Downloads need the local server.</b> The browser can open this page, but it cannot write downloaded files to a folder on this computer or keep partial files after a reload. Start the local server (<code>node server/server.js</code> in <code>apps/filecraft</code>), open <code>http://127.0.0.1:4318/</code>, then use Local server.</div>' +
      (L.serverAvailable ? '<p style="margin-top:8px"><button class="btn primary sm" type="button" data-action="lib-mode" data-mode="server">Use Local server</button></p>' : '');
  }
  function dlRowHTML(d) {
    const st = DL_STATUS[d.status] || d.status;
    const pct = Math.max(0, Math.min(100, Number(d.percent) || 0));
    const indet = d.status === 'downloading' && !d.size;
    const showBar = d.status !== 'cancelled';
    const prog = showBar ? '<div class="fc-lib-dlbar' + (indet ? ' indet' : '') + '" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(pct) + '"><i style="width:' + pct + '%"></i></div>' : '';
    const meta = [];
    if (d.status === 'complete') meta.push(fmtBytes(d.received) + (d.size ? ' of ' + fmtBytes(d.size) : '') + ' · 100%');
    else if (d.size) meta.push(fmtBytes(d.received) + ' of ' + fmtBytes(d.size) + ' · ' + pct.toFixed(1) + '%');
    else meta.push(fmtBytes(d.received) + ' received');
    if (d.status === 'downloading') meta.push(d.speed ? fmtBytes(d.speed) + '/s' + (d.etaSeconds ? ' · ' + fmtEta(d.etaSeconds) + ' left' : '') : 'Starting…');
    meta.push((d.parts || 1) + (d.parts === 1 ? ' connection' : ' connections'));
    meta.push(d.target === 'downloads' ? 'Downloads folder' : 'Source: ' + (d.libraryName || ('#' + d.libraryId)));
    let checksum = '';
    if (d.expectedSha256) {
      if (d.status === 'complete') checksum = d.sha256Ok ? '<span class="fc-lib-dlok">SHA-256 matches</span> <code>' + esc(String(d.sha256 || '').slice(0, 16)) + '…</code>' : '<span class="fc-lib-dlstale">SHA-256 does not match</span>';
      else if (d.sha256 && d.sha256Ok === false) checksum = '<span class="fc-lib-dlstale">SHA-256 does not match the expected value</span> <code>' + esc(String(d.sha256).slice(0, 16)) + '…</code>';
      else checksum = 'SHA-256 will be checked at the end';
    } else if (d.sha256) checksum = 'SHA-256 <code>' + esc(String(d.sha256).slice(0, 16)) + '…</code>';
    const dest = d.finalPath || d.dir;
    const acts = [];
    const b = (act, label) => '<button class="btn sm" type="button" data-action="lib-dl-' + act + '" data-id="' + Number(d.id) + '">' + esc(label) + '</button>';
    if (d.status === 'downloading' || d.status === 'queued') acts.push(b('pause', 'Pause'));
    if (d.status === 'paused') acts.push(b('resume', 'Resume'));
    if (d.status === 'error' && !d.finalPath) { acts.push(b('resume', 'Resume')); acts.push(b('retry', 'Retry')); }
    if (d.status === 'cancelled' || (d.status === 'error' && d.finalPath)) acts.push(b('retry', 'Retry'));
    if (d.status === 'downloading' || d.status === 'queued' || d.status === 'paused') acts.push(b('cancel', 'Cancel'));
    acts.push(b('remove', d.finalPath ? 'Remove record' : 'Remove'));
    return '<div class="fc-lib-dlitem" data-dl-id="' + Number(d.id) + '">' +
      '<div class="fc-lib-dlitem-top"><div class="fc-lib-dlname"><b>' + esc(d.filename) + '</b><small>' + esc(d.url) + '</small></div><span class="fc-lib-dlstatus ' + esc(d.status) + '">' + esc(st) + '</span></div>' +
      prog +
      '<div class="fc-lib-dlmeta"><span>' + esc(meta.join(' · ')) + '</span>' + (dest ? '<span>Saved: <code>' + esc(dest) + '</code></span>' : '') + (checksum ? '<span>' + checksum + '</span>' : '') + '</div>' +
      (d.error ? '<p class="fc-lib-dlerr">' + esc(d.error) + '</p>' : '') +
      '<div class="fc-lib-dlacts">' + acts.join('') + '</div></div>';
  }
  function renderDownloadsList() {
    const list = $('fc-lib-dl-list');
    if (!list) return;
    const items = L.dl.items || [];
    if (!items.length) { list.innerHTML = '<div class="fc-lib-empty">No downloads yet. Paste an http or https link above and press <b>Download</b>.</div>'; return; }
    list.innerHTML = items.map(dlRowHTML).join('');
  }
  function renderDownloads() {
    $('fc-lib-crumbs').innerHTML = '';
    $('fc-lib-more').innerHTML = '';
    if (L.storeMode === 'browser') {
      stopDlPoll();
      setMeta('Downloads · local server needed');
      $('fc-lib-body').innerHTML = dlBrowserHTML();
      return;
    }
    setMeta(dlMetaText());
    const st = L.dl.settings;
    if (!st) { $('fc-lib-body').innerHTML = '<div class="fc-lib-empty">Loading downloads…</div>'; return; }
    const f = L.dl.form || {};
    const targets = L.libs.filter((l) => l.source !== 'pull' && l.rootPath);
    const targetVal = f.target || '';
    const html = [];
    html.push('<div class="fc-lib-dlwrap">');
    html.push('<div class="fc-lib-dlhead"><b>Download files</b><small>http and https links, up to ' + st.connections + ' connections per file. Partial files stay on disk for pause and resume. Magnet links and torrent files are not supported.</small></div>');
    html.push('<div class="fc-lib-dlform">' +
      '<label class="grow">Link <input type="url" id="fc-dl-url" placeholder="https://example.com/file.zip" autocomplete="off" spellcheck="false" value="' + esc(f.url || '') + '"></label>' +
      '<label>File name (optional)<input type="text" id="fc-dl-name" maxlength="180" placeholder="from the link" autocomplete="off" value="' + esc(f.filename || '') + '"></label>' +
      '<label>Save in <select id="fc-dl-target"><option value="">Downloads folder (' + esc(st.downloadDir) + ')</option>' + targets.map((l) => '<option value="library:' + l.id + '"' + (targetVal === 'library:' + l.id ? ' selected' : '') + '>' + esc(l.name) + ' (' + esc(l.rootPath) + ')</option>').join('') + '</select></label>' +
      '<label>Expected SHA-256 (optional)<input type="text" id="fc-dl-sha" maxlength="64" placeholder="64 hex characters" autocomplete="off" spellcheck="false" value="' + esc(f.sha256 || '') + '"></label>' +
      '<button class="btn primary sm" type="button" data-action="lib-dl-add">Download</button>' +
      '</div>');
    html.push('<p class="fc-lib-err" id="fc-dl-err" role="alert">' + esc(L.dl.err || '') + '</p>');
    html.push('<details class="fc-lib-dlsettings"><summary>Download settings</summary><div class="fc-lib-dlsetrow">' +
      '<label>Download folder <input type="text" id="fc-dl-dir" value="' + esc(st.downloadDir || '') + '" autocomplete="off" spellcheck="false"></label>' +
      '<label>At the same time <select id="fc-dl-max">' + [1, 2, 3, 4, 5].map((n) => '<option value="' + n + '"' + (n === st.maxActive ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>' +
      '<label>Connections per file <select id="fc-dl-conn">' + [1, 2, 3, 4, 5, 6, 7, 8].map((n) => '<option value="' + n + '"' + (n === st.connections ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>' +
      '<button class="btn sm" type="button" data-action="lib-dl-save-settings">Save settings</button>' +
      '</div><p class="fc-lib-hint">The download folder is for new downloads that do not pick a source. Files saved into a source root are scanned into that source when they finish.</p></details>');
    html.push('<div id="fc-lib-dl-list"></div></div>');
    $('fc-lib-body').innerHTML = html.join('');
    renderDownloadsList();
  }
  function applyDownloads(data) {
    if (!data) return;
    const old = new Map((L.dl.items || []).map((d) => [d.id, d.status]));
    if (Array.isArray(data.downloads)) L.dl.items = data.downloads;
    if (data.settings) L.dl.settings = data.settings;
    let refreshLibs = false;
    for (const d of L.dl.items) {
      const was = old.get(d.id);
      if (was && was !== d.status && (d.status === 'complete' || d.status === 'error') && d.libraryId) refreshLibs = true;
    }
    if (refreshLibs) setTimeout(() => { if (L.open) refreshLibraries({ poll: true }).catch(() => {}); }, 350);
    scheduleDlPoll();
  }
  function scheduleDlPoll() {
    stopDlPoll();
    if (!L.open || L.tab !== 'downloads' || L.storeMode !== 'server') return;
    if (!(L.dl.items || []).some((d) => d.status === 'downloading' || d.status === 'queued')) return;
    L.dl.timer = setTimeout(() => { if (L.open && L.tab === 'downloads' && L.storeMode === 'server') loadDownloads(true); }, 900);
  }
  async function loadDownloads(quiet) {
    stopDlPoll();
    if (L.tab !== 'downloads') return;
    if (L.storeMode !== 'server') { L.loadToken++; L.dl.err = ''; L.dl.settings = null; renderDownloads(); return; }
    const token = ++L.loadToken;
    const first = !$('fc-lib-dl-list');
    if (!quiet || first) {
      if (!L.dl.settings) setMeta('Loading downloads…');
      try {
        const data = await api('/api/downloads');
        if (token !== L.loadToken || !L.open || L.tab !== 'downloads' || L.storeMode !== 'server') return;
        L.dl.err = '';
        applyDownloads(data);
        if (first || !L.dl.loaded) { L.dl.loaded = true; renderDownloads(); }
        else { setMeta(dlMetaText()); renderDownloadsList(); }
        scheduleDlPoll();
      } catch (e) {
        if (!L.open || L.tab !== 'downloads') return;
        showLoadError(e.message || String(e));
      }
      return;
    }
    try {
      const data = await api('/api/downloads');
      if (token !== L.loadToken || !L.open || L.tab !== 'downloads' || L.storeMode !== 'server') return;
      applyDownloads(data);
      if ($('fc-lib-dl-list')) { setMeta(dlMetaText()); renderDownloadsList(); } else renderDownloads();
      scheduleDlPoll();
    } catch (e) { scheduleDlPoll(); }
  }
  async function dlAdd() {
    dlReadForm();
    const f = L.dl.form;
    const url = String(f.url || '').trim();
    const errEl = $('fc-dl-err');
    L.dl.err = '';
    if (!url) {
      L.dl.err = 'Type or paste an http or https link.';
      if (errEl) errEl.textContent = L.dl.err; else renderDownloads();
      return;
    }
    const btn = document.querySelector('[data-action="lib-dl-add"]');
    if (btn) btn.disabled = true;
    try {
      const data = await api('/api/downloads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, filename: f.filename || '', target: f.target || '', sha256: f.sha256 || '' }) });
      L.dl.form.url = ''; L.dl.form.filename = ''; L.dl.form.sha256 = '';
      L.dl.err = '';
      applyDownloads(data);
      renderDownloads();
      toast('Download added.');
    } catch (e) {
      L.dl.err = e.message || String(e);
      if (errEl) errEl.textContent = L.dl.err; else toast(L.dl.err);
    } finally {
      const b = document.querySelector('[data-action="lib-dl-add"]');
      if (b) b.disabled = false;
    }
  }
  async function dlSaveSettings() {
    dlReadForm();
    const dir = $('fc-dl-dir') ? $('fc-dl-dir').value : '';
    const maxActive = $('fc-dl-max') ? Number($('fc-dl-max').value) : 2;
    const connections = $('fc-dl-conn') ? Number($('fc-dl-conn').value) : 4;
    try {
      const data = await api('/api/downloads/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ downloadDir: dir, maxActive, connections }) });
      applyDownloads(data);
      renderDownloads();
      toast('Download settings saved.');
    } catch (e) { toast('Could not save settings: ' + (e.message || e)); }
  }
  async function dlAction(action, id) {
    if (!id) return;
    const label = { pause: 'paused', resume: 'resumed', retry: 'started again', cancel: 'cancelled', remove: 'removed' }[action] || action;
    try {
      const data = await api('/api/downloads/' + id + (action === 'remove' ? '' : '/' + action), { method: action === 'remove' ? 'DELETE' : 'POST' });
      applyDownloads(data);
      if ($('fc-lib-dl-list')) { setMeta(dlMetaText()); renderDownloadsList(); } else renderDownloads();
      toast('Download ' + label + '.');
    } catch (e) { toast('Could not ' + action + ' the download: ' + (e.message || e)); }
  }

  /* ---------- file actions ---------- */
  /* Full path of a library file: the library root path (for example \\\\fileserver\\folder\\folder) plus the file path inside it. */
  function joinFullPath(root, rel) {
    const b = String(root || '').replace(/[\\/]+$/, '');
    const r = String(rel || '').replace(/^[\\/]+/, '');
    if (!b) return r;
    const win = /^[A-Za-z]:[\\/]/.test(b) || b.indexOf('\\') >= 0;
    return b + (win ? '\\' : '/') + (win ? r.replace(/\//g, '\\') : r.replace(/\\/g, '/'));
  }
  async function openRow(id) {
    try {
      qpClose(); closeCompareModal();
      toast('Opening in FileCraft…');
      const meta = await api('/api/files/' + id);
      const size = Number(meta.size) || 0;
      const fullPath = joinFullPath(meta.rootPath || meta.libraryPath || '', meta.relPath || meta.name || '');
      if (L.storeMode === 'browser') {
        if (size > BIG_OPEN_BYTES && window.FileCraftBrowser && typeof window.FileCraftBrowser.openBlob === 'function') {
          const f = await window.FileCraftBrowser.openBlob(id, dbSlug());
          window.dispatchEvent(new CustomEvent('fc-open-file', { detail: { name: meta.name, file: f, type: meta.mime, lastModified: meta.mtimeMs, fullPath } }));
          return;
        }
        const bytes = await window.FileCraftBrowser.readFile(id, dbSlug());
        window.dispatchEvent(new CustomEvent('fc-open-file', { detail: { name: meta.name, bytes, type: meta.mime, lastModified: meta.mtimeMs, fullPath } }));
        return;
      }
      const rawUrl = (window.FC_API || String)(withDb('/api/files/' + id + '/raw'));
      if (size > BIG_OPEN_BYTES) {
        /* Large file on the local server: FileCraft fetches only the start; media plays from the stream. */
        window.dispatchEvent(new CustomEvent('fc-open-file', { detail: { name: meta.name, type: meta.mime, lastModified: meta.mtimeMs, fullPath,
          remote: { url: rawUrl, headUrl: rawUrl + '&head=' + BIG_HEAD_BYTES, size: size, sha256: meta.sha256 || '' } } }));
        return;
      }
      const res = await fetch(rawUrl);
      if (!res.ok) throw new Error('The file is no longer on disk. Scan the source again.');
      const bytes = new Uint8Array(await res.arrayBuffer());
      window.dispatchEvent(new CustomEvent('fc-open-file', { detail: { name: meta.name, bytes, type: meta.mime, lastModified: meta.mtimeMs, fullPath } }));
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
  /* ---------- server folder browser: pick a folder as the server sees it ---------- */
  function browseServer() {
    let d = document.getElementById('fc-srvbrowse');
    if (d) d.remove();
    d = document.createElement('dialog');
    d.id = 'fc-srvbrowse'; d.className = 'fc-dialog';
    d.style.cssText = 'width:min(720px,94vw);max-height:86vh;padding:0';
    d.innerHTML = '<h3 style="margin:0;padding:10px 14px">Pick a folder on the server</h3>'
      + '<div style="padding:0 14px 8px"><div class="fc-sb-path" style="font:12px/1.4 ui-monospace,monospace;word-break:break-all;margin-bottom:6px"></div>'
      + '<div style="display:flex;gap:6px;margin-bottom:8px"><button type="button" class="btn sm" data-up title="The folder above">↑ Up</button><input class="fc-sb-go" type="text" style="flex:1" placeholder="Type \\\\server\\share\\folder and press Enter"></div>'
      + '<div class="fc-sb-list" style="max-height:52vh;overflow:auto;border:1px solid #0002;border-radius:6px"></div>'
      + '<p class="fc-sb-err" style="color:#b03a2e;margin:6px 0 0"></p></div>'
      + '<div class="fc-dialog-foot" style="display:flex;gap:6px;justify-content:flex-end;padding:8px 14px"><small class="fc-sb-info" style="margin-right:auto"></small><button type="button" class="btn sm" data-close>Cancel</button><button type="button" class="btn primary sm" data-pick title="Put this folder in the box and scan it">Scan this folder</button></div>';
    document.body.appendChild(d);
    if (window.FileCraftWindow && window.FileCraftWindow.dress) { try { window.FileCraftWindow.dress(d); } catch (e) { /* plain dialog */ } }
    let cur = null;
    const q = (s) => d.querySelector(s);
    async function go(p) {
      q('.fc-sb-err').textContent = '';
      try {
        const r = await api('/api/browse?path=' + encodeURIComponent(p || ''));
        cur = r;
        q('.fc-sb-path').textContent = r.unc || r.path || 'Folders the server can show';
        q('[data-up]').disabled = !r.parent;
        q('[data-pick]').disabled = !r.path;
        q('.fc-sb-info').textContent = r.path ? r.dirs.length.toLocaleString('en-US') + (r.dirs.length === 1 ? ' folder · ' : ' folders · ') + r.files.toLocaleString('en-US') + (r.files === 1 ? ' file here' : ' files here') : '';
        q('.fc-sb-list').innerHTML = r.dirs.length ? r.dirs.map((x) => '<div class="fc-sb-row" data-p="' + esc(x.path) + '" style="display:flex;gap:8px;padding:5px 8px;cursor:pointer;border-bottom:1px solid #0001" title="' + esc(x.unc || x.path) + '"><span>📁</span><b style="flex:1;font-weight:600">' + esc(x.name) + '</b><small style="color:#777">' + (x.dirs != null ? x.dirs + (x.dirs === 1 ? ' folder · ' : ' folders · ') + x.files + (x.files === 1 ? ' file' : ' files') : '') + '</small></div>').join('')
          : '<div style="padding:10px;color:#777">No folders inside. Press Scan this folder to use this one.</div>';
      } catch (e) { q('.fc-sb-err').textContent = (e && e.message) || String(e); }
    }
    d.addEventListener('click', (e) => {
      const row = e.target.closest('.fc-sb-row');
      if (row) { go(row.dataset.p); return; }
      if (e.target.closest('[data-up]') && cur && cur.parent) { go(cur.parent); return; }
      if (e.target.closest('[data-close]')) { d.close(); d.remove(); return; }
      if (e.target.closest('[data-pick]') && cur && cur.path) {
        $('fc-lib-path').value = cur.unc || cur.path;
        const nm = $('fc-lib-name'); if (nm && !nm.value.trim()) nm.value = pathBase(cur.path);
        d.close(); d.remove();
        addScanSource();
      }
    });
    q('.fc-sb-go').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(e.target.value.trim()); });
    d.showModal();
    const typed = $('fc-lib-path').value.trim();
    go(typed);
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
      toast('Scanning ' + lib.name + ' into "' + ((dbInfo(L.db) || {}).name || L.db) + '"…');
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
  function removeActive() {
    const lib = activeLib(); if (!lib) return;
    askRemoveSource(lib.id);
  }
  /* Show the validation dialog before a source is removed. The Remove button and the right-click menu both use it. */
  function askRemoveSource(id) {
    const lib = L.libs.find((l) => l.id === Number(id));
    if (!lib) { toast('That source is no longer in this database.'); return; }
    if (L.dbBusy) return;
    L.rmPending = lib.id;
    const dbName = currentDbName() || L.db || 'this database';
    const one = lib.fileCount === 1;
    const files = Number(lib.fileCount || 0).toLocaleString('en-US') + ' file' + (one ? '' : 's');
    const leave = one ? 'leaves' : 'leave';
    const busy = isBusy(lib);
    let text, hint;
    if (L.storeMode === 'browser') {
      text = 'Remove "' + lib.name + '" from this browser database? Its ' + files + ' ' + leave + ' the list and search. The folder and its database file stay where they are.';
      hint = 'This cannot be undone in FileCraft. You can add the folder or files again later.';
    } else if (lib.source === 'upload') {
      text = 'Remove "' + lib.name + '" and delete its copied files inside FileCraft? Its ' + files + (one ? ' is' : ' are') + ' deleted from FileCraft. Your original folder is not touched.';
      hint = 'This cannot be undone.';
    } else if (lib.source === 'pull') {
      text = 'Remove the pulled copy "' + lib.name + '"? Its ' + files + ' ' + leave + ' this database. The first database is not changed.';
      hint = 'Files stay on disk.';
    } else {
      text = 'Remove "' + lib.name + '" from the library? Its ' + files + ' ' + leave + ' the list and search. Files in ' + (lib.rootPath || 'the folder') + ' stay where they are.';
      hint = 'This cannot be undone in FileCraft. You can scan the folder again later.';
    }
    $('fc-lib-rm-title').textContent = 'Remove "' + lib.name + '"?';
    $('fc-lib-rm-sub').textContent = (busy ? 'This source is busy now. ' : '') + 'Database: ' + dbName + ' · ' + files;
    $('fc-lib-rm-text').textContent = text;
    $('fc-lib-rm-hint').textContent = hint;
    $('fc-lib-rm-err').textContent = '';
    const ok = $('fc-lib-rm-confirm'); ok.disabled = false; ok.textContent = 'Remove source';
    const m = $('fc-lib-rmmodal'); m.hidden = false;
    ok.focus();
  }
  function closeRemoveModal() {
    const m = $('fc-lib-rmmodal'); if (m) m.hidden = true;
    L.rmPending = 0;
  }
  async function doRemoveSource() {
    const lib = L.libs.find((l) => l.id === L.rmPending);
    if (!lib) { closeRemoveModal(); return; }
    if (L.dbBusy) return;
    const ok = $('fc-lib-rm-confirm'), err = $('fc-lib-rm-err');
    L.dbBusy = true;
    if (ok) { ok.disabled = true; ok.textContent = 'Removing…'; }
    if (err) err.textContent = '';
    try {
      await api('/api/libraries/' + lib.id, { method: 'DELETE' });
      const wasActive = L.activeId === lib.id;
      const name = lib.name;
      closeRemoveModal();
      toast('Removed ' + name + '.');
      if (wasActive) { L.activeId = null; L.path = ''; }
      resetSelection();
      await refreshLibraries();
      if (wasActive) {
        if (L.activeId === null) L.activeId = L.libs.length ? L.libs[0].id : 0;
        if (L.activeId > 0) await selectLibrary(L.activeId);
        else { L.activeId = 0; L.tab = 'browse'; syncTab(); renderSources(); renderSourceBar(); renderWorkTabs(); renderTabs(); await loadActive(); }
      } else if (L.tab !== 'browse') await loadActive();
    } catch (e) {
      if (err) err.textContent = e.message || String(e);
      toast('Could not remove the source: ' + (e.message || e));
      if (ok) { ok.disabled = false; ok.textContent = 'Remove source'; }
    } finally { L.dbBusy = false; }
  }
  async function openSource(id) {
    const n = Number(id) || 0;
    if (n > 0 && !L.libs.some((l) => l.id === n)) { toast('That source is no longer in this database.'); return; }
    await selectLibrary(n);
  }
  async function searchSource(id) {
    const n = Number(id) || 0;
    if (n > 0 && !L.libs.some((l) => l.id === n)) { toast('That source is no longer in this database.'); return; }
    L.activeId = n; L.path = '';
    resetSelection();
    renderSources(); renderSourceBar(); renderWorkTabs(); renderPins();
    setTab('search', true);
  }
  async function rescanSource(id) {
    const lib = L.libs.find((l) => l.id === Number(id)); if (!lib) return;
    if (L.uploading) { toast('Wait for the current folder copy to finish.'); return; }
    try {
      await api('/api/libraries/' + lib.id + '/rescan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force: false }) });
      if (L.activeId === lib.id) L.activeWasBusy = true;
      toast('Scanning ' + lib.name + '…');
      await refreshLibraries();
    } catch (e) { toast('Could not scan the source: ' + (e.message || e)); }
  }
  async function pullSource(id) {
    const lib = L.libs.find((l) => l.id === Number(id)); if (!lib) return;
    if (L.dbBusy) return;
    if (L.uploading || L.libs.some(isBusy)) { toast('Wait for the current scan or OCR job to finish before you pull again.'); return; }
    L.dbBusy = true;
    try {
      const out = await api('/api/libraries/' + lib.id + '/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      toast('Pulled again from "' + (out.from ? out.from.name : 'the first database') + '": ' + (out.files || 0) + ' file' + (out.files === 1 ? '' : 's') + '.');
      if (L.activeId === lib.id) L.activeWasBusy = false;
      await refreshLibraries();
      if (L.activeId === lib.id) await loadActive();
    } catch (e) { toast('Could not pull again: ' + (e.message || e)); }
    finally { L.dbBusy = false; renderDatabases(); }
  }
  function pinSource(id) {
    const lib = L.libs.find((l) => l.id === Number(id)); if (!lib) return;
    if (L.pins.some((p) => p.libraryId === lib.id && p.path === '')) { toast('This source is already pinned.'); return; }
    L.pins.unshift({ id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), libraryId: lib.id, path: '', name: lib.name });
    savePins(); renderPins(); toast('Pinned "' + lib.name + '".');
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
  async function walkDirHandle(dir, prefix, out) {
    try {
      for await (const h of dir.values()) {
        const rel = prefix + h.name;
        if (h.kind === 'directory') { out.dirs.push(rel); await walkDirHandle(h, rel + '/', out); }
        else {
          try { const file = await h.getFile(); out.files.push({ file, rel }); }
          catch (e) { /* skip an unreadable file */ }
        }
      }
    } catch (e) { /* skip an unreadable folder */ }
  }
  /* A FileCraft database file in the root of the chosen folder? Ask before adding it as a new source. */
  async function maybeFoundDbFile(sourceName, entries) {
    if (!sourceName || !L.open || L.storeMode !== 'browser' || !window.FileCraftBrowser || typeof window.FileCraftBrowser.parseDbFile !== 'function') return false;
    const dbEnt = (entries.files || []).find((x) => x.rel.indexOf('/') < 0 && /^FileCraft-.*\.filedb\.json$/i.test(x.rel));
    if (!dbEnt) return false;
    let text = '', parsed = null;
    try { text = await dbEnt.file.text(); parsed = window.FileCraftBrowser.parseDbFile(text); } catch (e) { parsed = null; }
    if (!parsed || parsed.kind !== 'folder') return false;
    openFoundDialog({ rootName: sourceName, fileName: dbEnt.rel, text, parsed, entries, handle: null });
    return true;
  }
  /* Read the drop data now, before the browser clears it. First folder handles, then the older entry API. */
  function dropRoots(dt) {
    const items = dt && dt.items ? Array.from(dt.items) : [];
    const out = [];
    for (const it of items) {
      if (it.kind && it.kind !== 'file') continue;
      let hp = null, en = null;
      try { if (typeof it.getAsFileSystemHandle === 'function') hp = it.getAsFileSystemHandle(); } catch (e) { hp = null; }
      try { en = it.webkitGetAsEntry ? it.webkitGetAsEntry() : null; } catch (e) { en = null; }
      if (hp || en) out.push({ hp, en });
    }
    return out;
  }
  async function handleDrop(e) {
    if (!L.open) return;
    const dt = e.dataTransfer;
    if (!dt) return;
    const cand = dropRoots(dt);
    const entries = { files: [], dirs: [] };
    let sourceName = 'Dropped folder', got = 0;
    try {
      for (const c of cand) {
        let h = null;
        if (c.hp) { try { h = await c.hp; } catch (err) { h = null; } }
        if (h && h.kind === 'directory') {
          if (!got) sourceName = h.name || sourceName;
          await walkDirHandle(h, '', entries);
          got++;
        } else if (h && h.kind === 'file') {
          try { const file = await h.getFile(); if (!got) sourceName = file.name || sourceName; entries.files.push({ file, rel: file.name }); got++; }
          catch (err) { /* skip an unreadable file */ }
        } else if (c.en) {
          const en = c.en;
          if (en.isDirectory) {
            if (!got) sourceName = en.name || sourceName;
            const kids = await readAllEntries(en.createReader());
            for (const k of kids) await walkEntry(k, '', entries);
            got++;
          } else if (en.isFile) {
            if (!got) sourceName = en.name || sourceName;
            await walkEntry(en, '', entries);
            got++;
          }
        }
      }
    } catch (err) {
      const errEl = $('fc-lib-add-err'); if (errEl) errEl.textContent = 'Could not read the dropped folder: ' + (err.message || err);
      return;
    }
    if (got && (entries.files.length || entries.dirs.length)) {
      if (await maybeFoundDbFile(sourceName, entries)) return;
      await uploadEntries(sourceName, entries);
      return;
    }
    const files = Array.from(dt.files || []);
    if (files.length) await uploadFromFileList(files);
    else if (cand.length) { const errEl = $('fc-lib-add-err'); if (errEl) errEl.textContent = 'This browser cannot read a dropped folder. Press Add folder… or Link folder instead.'; }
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
    if (root && await maybeFoundDbFile(root || pathBase($('fc-lib-path').value) || 'Chosen folder', entries)) return;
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

  /* ---------- database link for the file detective page ---------- */
  function summarizeLibs(list) {
    let files = 0, bytes = 0, folders = 0;
    for (const l of list || []) { files += Number(l.fileCount) || 0; bytes += Number(l.totalBytes) || 0; folders += Number(l.folderCount) || 0; }
    return { sources: (list || []).length, files, bytes, folders };
  }
  async function currentServerSummary(db) {
    const res = await fetch(withDb('/api/health', db), { cache: 'no-store' });
    if (!res.ok) return null;
    const h = await res.json();
    const cur = (h && h.database) || { slug: db, name: db };
    const lr = await fetch(withDb('/api/libraries', cur.slug), { cache: 'no-store' });
    if (!lr.ok) return null;
    const data = await lr.json();
    return Object.assign({ mode: 'server', browser: false, slug: cur.slug, name: cur.name }, summarizeLibs(data.libraries));
  }
  async function currentDbSummary() {
    if (L.booted && L.health && L.bootedMode === L.storeMode) {
      const cur = dbInfo(L.db);
      if (cur) return Object.assign({ mode: L.storeMode, browser: L.storeMode === 'browser', slug: L.db, name: cur.name, temp: Boolean(cur.temp) }, summarizeLibs(L.libs));
    }
    if (L.storeMode === 'server') {
      try { const s = await currentServerSummary(L.db || 'default'); if (s) return s; } catch (e) { /* server not running */ }
    }
    if (window.FileCraftBrowser) {
      try {
        const out = await window.FileCraftBrowser.api('/api/databases', {}, L.storeMode === 'browser' ? (L.db || '') : '');
        const cur = (out && out.current) || {};
        const libs = await window.FileCraftBrowser.api('/api/libraries', {}, cur.slug || '');
        return Object.assign({ mode: 'browser', browser: true, slug: cur.slug || '', name: cur.name || '', temp: Boolean(cur.temp) }, summarizeLibs(libs.libraries));
      } catch (e) { /* browser storage off */ }
    }
    return null;
  }
  async function fetchJsonDb(db, path, opts) {
    const res = await fetch(withDb(path, db), opts || {});
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { error: text || res.statusText }; }
    if (!res.ok) { const er = new Error(data.error || ('Request failed (' + res.status + ')')); er.status = res.status; throw er; }
    return data;
  }
  async function uploadEntriesToServerDb(db, name, entries, onProgress) {
    const files = entries.files || [], dirs = entries.dirs || [];
    const total = files.length, bytesTotal = files.reduce((s, x) => s + (x.file.size || 0), 0);
    const created = await fetchJsonDb(db, '/api/libraries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, upload: true, kind: 'drop', ocr: true }) });
    const lib = created.library;
    let failed = 0, lastErr = '', next = 0, done = 0, bytesDone = 0;
    const worker = async () => {
      for (;;) {
        const i = next++;
        if (i >= files.length) return;
        const ent = files[i];
        try {
          const res = await fetch(withDb('/api/libraries/' + lib.id + '/files?path=' + encodeURIComponent(ent.rel), db), {
            method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'x-fc-mtime': String(ent.file.lastModified || Date.now()) }, body: ent.file,
          });
          if (!res.ok) { let msg = 'Copy failed (' + res.status + ')'; try { const j = await res.json(); if (j.error) msg = j.error; } catch (e2) { /* use default */ } throw new Error(msg); }
        } catch (e) { failed++; lastErr = e.message || String(e); }
        done++; bytesDone += ent.file.size || 0;
        if (onProgress) onProgress({ phase: 'copy', done, total, bytesDone, bytesTotal });
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, Math.max(1, files.length)) }, worker));
    const prefixes = new Set();
    for (const f of files) { let p = f.rel; while (p.includes('/')) { p = p.slice(0, p.lastIndexOf('/')); prefixes.add(p); } }
    for (const d of dirs) {
      if (prefixes.has(d)) continue;
      let hasChild = false;
      for (const p of prefixes) { if (p === d || p.indexOf(d + '/') === 0) { hasChild = true; break; } }
      if (hasChild) continue;
      try { await fetchJsonDb(db, '/api/libraries/' + lib.id + '/folders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: d }) }); } catch (e) { /* skip an unnamed folder */ }
    }
    if (onProgress) onProgress({ phase: 'indexing', done, total, bytesDone, bytesTotal });
    await fetchJsonDb(db, '/api/libraries/' + lib.id + '/finish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (failed) throw new Error('Copied ' + (total - failed) + ' of ' + total + ' files. ' + failed + ' failed. ' + lastErr);
    return Object.assign({}, lib, { fileCount: total, totalBytes: bytesTotal });
  }
  async function addFolderToDb(dbSlug, sourceName, entries, opts) {
    const o = opts || {};
    const name = String(sourceName || 'Folder').trim().slice(0, 80) || 'Folder';
    let mode = L.storeMode;
    if (mode === 'server') {
      let up = false;
      try { up = await checkServerAvailable(); } catch (e) { up = false; }
      if (up) {
        const db = dbSlug || L.db || 'default';
        const isCur = !dbSlug || dbSlug === (L.db || 'default');
        if (o.onProgress) o.onProgress({ phase: 'copy', done: 0, total: (entries.files || []).length, bytesDone: 0, bytesTotal: 0 });
        const lib = await uploadEntriesToServerDb(db, name, entries, o.onProgress);
        if (isCur && L.booted && L.bootedMode === 'server') { try { await refreshLibraries(); renderDatabases(); } catch (e) { /* ignore */ } }
        window.dispatchEvent(new CustomEvent('fc-library-changed'));
        let summary = null;
        try { summary = await currentServerSummary(db); } catch (e) { summary = null; }
        return { mode: 'server', database: (summary && summary.name) || dbNameForSlug(db, db), summary, library: lib };
      }
      if (!window.FileCraftBrowser) throw new Error('Local server is not running and this browser cannot store the library.');
      mode = 'browser';
    }
    if (!window.FileCraftBrowser) throw new Error('This browser cannot store the library.');
    if (o.onProgress) o.onProgress({ phase: 'saving', done: 0, total: (entries.files || []).length });
    const dbOut = await window.FileCraftBrowser.api('/api/databases', {}, dbSlug || L.db || '');
    const curSlug = (dbOut.current && dbOut.current.slug) || dbSlug || L.db || '';
    const isCur = !dbSlug || dbSlug === (L.db || '');
    const lib = await window.FileCraftBrowser.addFolderFromFiles(name, entries, curSlug, o.onProgress, { replaceLibId: o.replaceLibId });
    if (o.onProgress) o.onProgress({ phase: 'done', done: (entries.files || []).length, total: (entries.files || []).length });
    if (isCur && L.booted && L.bootedMode === 'browser') { try { await refreshLibraries(); renderDatabases(); } catch (e) { /* ignore */ } }
    window.dispatchEvent(new CustomEvent('fc-library-changed'));
    const summary = isCur ? await currentDbSummary() : null;
    const dbName = (summary && summary.name) || ((dbOut.databases || []).find((d) => d.slug === curSlug) || {}).name || dbNameForSlug(curSlug, (dbOut.current && dbOut.current.name) || '');
    return { mode: 'browser', database: dbName, summary, library: lib };
  }
  async function addFolderHandleToDb(dbSlug, handle, opts) {
    const o = opts || {};
    if (!window.FileCraftBrowser) throw new Error('This browser cannot store the library.');
    const dbOut = await window.FileCraftBrowser.api('/api/databases', {}, dbSlug || L.db || '');
    const curSlug = (dbOut.current && dbOut.current.slug) || dbSlug || L.db || '';
    const isCur = !dbSlug || dbSlug === (L.db || '');
    if (o.onProgress) o.onProgress({ phase: 'saving', done: 0, total: 0 });
    const lib = await window.FileCraftBrowser.addFolderFromHandle(handle, curSlug, o.onProgress);
    if (o.onProgress) o.onProgress({ phase: 'done', done: lib.fileCount || 0, total: lib.fileCount || 0 });
    if (isCur && L.booted && L.bootedMode === 'browser') { try { await refreshLibraries(); renderDatabases(); } catch (e) { /* ignore */ } }
    window.dispatchEvent(new CustomEvent('fc-library-changed'));
    const summary = isCur ? await currentDbSummary() : null;
    const dbName = (summary && summary.name) || ((dbOut.databases || []).find((d) => d.slug === curSlug) || {}).name || dbNameForSlug(curSlug, (dbOut.current && dbOut.current.name) || '');
    return { mode: 'browser', database: dbName, summary, library: lib };
  }
  /* ---------- what-is-where: remove a stored copy from another database ---------- */
  async function listDbLibraries(dbSlug) {
    const slug = dbSlug || L.db || '';
    const mode = (L.booted && L.bootedMode) || L.storeMode;
    if (mode === 'server' && L.storeMode === 'server') {
      let up = false;
      try { up = await checkServerAvailable(); } catch (e) { up = false; }
      if (up) {
        const data = await fetchJsonDb(slug || 'default', '/api/libraries');
        return { mode: 'server', libraries: data.libraries || [] };
      }
      if (!window.FileCraftBrowser) throw new Error('Local server is not running and this browser cannot open the library.');
    }
    if (!window.FileCraftBrowser) throw new Error('This browser cannot open the library.');
    const out = await window.FileCraftBrowser.api('/api/libraries', {}, slug);
    return { mode: 'browser', libraries: (out && out.libraries) || [] };
  }
  async function removeStoredCopy(dbSlug, libId) {
    if (!libId) throw new Error('The stored copy is not known.');
    const slug = dbSlug || L.db || '';
    const mode = (L.booted && L.bootedMode) || L.storeMode;
    if (mode === 'server' && L.storeMode === 'server') {
      let up = false;
      try { up = await checkServerAvailable(); } catch (e) { up = false; }
      if (up) {
        const out = await fetchJsonDb(slug || 'default', '/api/libraries/' + libId, { method: 'DELETE' });
        if (L.booted && L.bootedMode === 'server' && slug === (L.db || 'default')) { try { await refreshLibraries(); renderDatabases(); } catch (e) { /* ignore */ } }
        window.dispatchEvent(new CustomEvent('fc-library-changed'));
        return out;
      }
      if (!window.FileCraftBrowser) throw new Error('Local server is not running and this browser cannot open the library.');
    }
    if (!window.FileCraftBrowser) throw new Error('This browser cannot open the library.');
    const out = await window.FileCraftBrowser.api('/api/libraries/' + libId, { method: 'DELETE' }, slug);
    if (L.booted && L.bootedMode === 'browser' && slug === (L.db || '')) { try { await refreshLibraries(); renderDatabases(); } catch (e) { /* ignore */ } }
    window.dispatchEvent(new CustomEvent('fc-library-changed'));
    return out;
  }
  async function removeStoredRecord(dbSlug, dbName, libId, sourceName) {
    let slug = dbSlug || '';
    const label = dbName || dbSlug || 'database';
    /* Older records can have a database name but no slug: find the slug by name. */
    if (!slug && dbName) {
      try {
        const all = await listDatabases();
        const hit = (all.databases || []).find((d) => !d.temp && d.name === dbName);
        if (hit) slug = hit.slug;
      } catch (e) { /* use the active database */ }
      if (!slug) throw new Error('Database "' + dbName + '" was not found. Look for the stored copy in the File library.');
    }
    if (libId) return removeStoredCopy(slug, libId);
    /* Older records have no source id: find one source in that database with the item name. */
    const db = await listDbLibraries(slug);
    const name = String(sourceName || 'Folder').trim().slice(0, 80) || 'Folder';
    const hits = (db.libraries || []).filter((l) => l.source !== 'pull' && String(l.name || '').trim() === name);
    if (!hits.length) throw new Error('The stored copy is not in "' + label + '" now. Look for it in the File library.');
    if (hits.length > 1) throw new Error('There are ' + hits.length + ' sources named "' + name + '" in "' + label + '". Remove the right one in the File library.');
    await removeStoredCopy(slug, hits[0].id);
    return { ok: true, removed: hits[0].name };
  }
  function addFolderToCurrentDb(sourceName, entries, opts) { return addFolderToDb('', sourceName, entries, opts); }
  function addFolderHandleToCurrentDb(handle, opts) { return addFolderHandleToDb('', handle, opts); }
  function dbEntryOut(d) {
    const out = { slug: d.slug, name: d.name, isDefault: Boolean(d.isDefault), temp: Boolean(d.temp) };
    if (d.sources != null) { out.sources = Number(d.sources) || 0; out.files = Number(d.files) || 0; out.bytes = Number(d.bytes) || 0; }
    return out;
  }
  function tempStoreReady() { return Boolean(window.FileCraftBrowser && typeof window.FileCraftBrowser.tempList === 'function'); }
  async function tempList() { return tempStoreReady() ? window.FileCraftBrowser.tempList() : []; }
  async function tempPut(rec) {
    if (!tempStoreReady()) throw new Error('Temp storage is not available in this browser.');
    return window.FileCraftBrowser.tempPut(rec);
  }
  async function tempUpdate(key, patch) { return tempStoreReady() && key ? window.FileCraftBrowser.tempUpdate(key, patch) : null; }
  async function tempDelete(key) { if (tempStoreReady() && key) await window.FileCraftBrowser.tempDelete(key); }
  async function tempClear() { if (tempStoreReady()) await window.FileCraftBrowser.tempClear(); }
  function tempDbName() { return window.FileCraftBrowser && window.FileCraftBrowser.tempDbName ? window.FileCraftBrowser.tempDbName() : 'Temp — this browser'; }
  async function exportDatabaseCopy(slug, name) {
    if (!window.FileCraftBrowser) throw new Error('This browser cannot store the library.');
    if (L.storeMode === 'server') throw new Error('Save a copy works for browser databases. In local server mode, the database file is on disk in the server data folder.');
    return window.FileCraftBrowser.exportDatabase(slug || L.db || '');
  }
  async function emptyDatabase(slug, name) {
    if (!slug) throw new Error('Pick a database.');
    const cleanName = name || dbNameForSlug(slug, slug);
    const mode = (L.booted && L.bootedMode) || L.storeMode;
    if (mode === 'browser') {
      if (!window.FileCraftBrowser) throw new Error('This browser cannot store the library.');
      await window.FileCraftBrowser.clearData(slug);
    } else {
      const data = await fetchJsonDb(slug, '/api/libraries');
      for (const l of data.libraries || []) await fetchJsonDb(slug, '/api/libraries/' + l.id, { method: 'DELETE' });
    }
    if (L.booted && L.bootedMode === L.storeMode) {
      try { await refreshAfterDbChange(); await loadDatabases(); } catch (e) { /* the page stays usable */ }
    }
    window.dispatchEvent(new CustomEvent('fc-library-changed'));
    window.dispatchEvent(new CustomEvent('fc-db-emptied', { detail: { slug, name: cleanName } }));
    return { ok: true, slug, name: cleanName };
  }
  async function listDatabases(opts) {
    const fresh = Boolean(opts && opts.fresh);
    if (!fresh && L.booted && L.bootedMode === L.storeMode && L.dbs.length) {
      const cur = dbInfo(L.db) || L.dbs.find((d) => d.isDefault) || L.dbs[0] || null;
      return {
        mode: L.storeMode, browser: L.storeMode === 'browser',
        current: cur ? { slug: cur.slug, name: cur.name, temp: Boolean(cur.temp) } : { slug: '', name: '', temp: false },
        databases: L.dbs.map(dbEntryOut),
      };
    }
    if (L.storeMode === 'browser' && window.FileCraftBrowser) {
      const out = await window.FileCraftBrowser.api('/api/databases', {}, L.db || '');
      return {
        mode: 'browser', browser: true,
        current: out.current || { slug: '', name: '', temp: false },
        databases: (out.databases || []).map(dbEntryOut),
      };
    }
    const res = await fetch(withDb('/api/databases?details=1', L.db || 'default'), { cache: 'no-store' });
    if (!res.ok) throw new Error('The local server is not running.');
    const data = await res.json();
    return {
      mode: 'server', browser: false,
      current: Object.assign({ slug: L.db || 'default', name: dbNameForSlug(L.db, L.db || 'default'), temp: false }, data.current || {}),
      databases: (data.databases || []).map((d) => {
        const out = dbEntryOut(d);
        if (Array.isArray(d.sources)) {
          out.sources = d.sources.length;
          out.files = d.sources.reduce((s, l) => s + (Number(l.fileCount) || 0), 0);
          out.bytes = d.sources.reduce((s, l) => s + (Number(l.totalBytes) || 0), 0);
        }
        return out;
      }),
    };
  }
  async function createDatabaseAndUse(name) {
    const clean = String(name || '').trim();
    if (!clean) throw new Error('Type a name for the new database.');
    if (clean.length > 60) throw new Error('Keep the database name to 60 characters or less.');
    if (L.dbBusy) throw new Error('Wait for the current database action to finish.');
    const blocked = dbSwitchBlocked();
    if (blocked) throw new Error(blocked);
    if (L.storeMode === 'server') {
      let up = false;
      try { up = await checkServerAvailable(); } catch (e) { up = false; }
      if (!up) throw new Error('The local server is not running. Start it, then try again.');
    }
    L.dbBusy = true;
    try {
      const out = await api('/api/databases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: clean }) });
      const prev = dbInfo(L.db);
      const prevNote = prev ? { slug: prev.slug, name: prev.name, files: L.libs.length > 0 } : null;
      rememberDb(out.database.slug);
      L.dbNote = prevNote && prevNote.slug !== out.database.slug ? prevNote : null;
      if (L.booted && L.bootedMode === L.storeMode) {
        L.landDb = true;
        await refreshAfterDbChange();
        await loadDatabases();
      } else {
        L.dbs = out.databases || L.dbs;
        window.dispatchEvent(new CustomEvent('fc-library-changed'));
      }
      return { slug: out.database.slug, name: out.database.name, note: dbNoteText() };
    } finally { L.dbBusy = false; }
  }
  /* Switch the database in use. It opens again after a page refresh. The primary (Master DB)
     changes only when opts.makePrimary is true. */
  async function switchDatabaseBySlug(slug, opts) {
    const makePrimary = Boolean(opts && opts.makePrimary);
    if (!slug) throw new Error('Pick a database.');
    if (L.dbBusy) throw new Error('Wait for the current database action to finish.');
    const canPrimary = L.storeMode === 'browser' && makePrimary && window.FileCraftBrowser;
    if (slug === (L.db || '')) {
      if (canPrimary && L.dbs.some((d) => d.slug === slug && !d.isDefault)) {
        await window.FileCraftBrowser.setDefault(slug);
        await loadDatabases();
      }
      return { slug, name: dbNameForSlug(slug, slug) };
    }
    if (L.booted && L.bootedMode === L.storeMode) {
      const blocked = dbSwitchBlocked();
      if (blocked) throw new Error(blocked);
      const old = L.db;
      const oldMaster = (L.dbs.find((d) => d.isDefault) || {}).slug || '';
      L.dbNote = null;
      L.dbBusy = true;
      try {
        rememberDb(slug);
        if (canPrimary) await window.FileCraftBrowser.setDefault(slug);
        L.landDb = true;
        await refreshAfterDbChange();
        await loadDatabases();
      } catch (e) {
        rememberDb(old);
        if (canPrimary && oldMaster) { try { await window.FileCraftBrowser.setDefault(oldMaster); } catch (e2) { /* ignore */ } }
        L.landDb = true;
        try { await refreshAfterDbChange(); await loadDatabases(); } catch (e2) { /* ignore */ }
        throw e;
      } finally { L.dbBusy = false; }
      return { slug, name: dbNameForSlug(slug, slug) };
    }
    if (L.storeMode === 'server') {
      let up = false;
      try { up = await checkServerAvailable(); } catch (e) { up = false; }
      if (!up) throw new Error('The local server is not running. Start it, then try again.');
    }
    rememberDb(slug);
    if (canPrimary) { try { await window.FileCraftBrowser.setDefault(slug); } catch (e) { /* ignore */ } }
    L.dbNote = null;
    L.dbs = [];
    window.dispatchEvent(new CustomEvent('fc-library-changed'));
    let name = '';
    try {
      const info = await listDatabases();
      const hit = (info.databases || []).find((d) => d.slug === slug) || {};
      name = hit.name || ((info.current && info.current.slug === slug && info.current.name) || '');
    } catch (e) { name = ''; }
    return { slug, name: name || dbNameForSlug(slug, slug) };
  }

  /* ---------- open and close the page ---------- */
  function showExports(on) {
    $('fc-lib-export').hidden = !on;
    $('fc-lib-export-csv').hidden = !on;
  }
  function dbInfo(slug) { return L.dbs.find((d) => d.slug === slug) || null; }
  function dbNameForSlug(slug, fallback) {
    const info = dbInfo(slug);
    if (info && info.name) return info.name;
    if (L.health && L.health.database && L.health.database.slug === slug && L.health.database.name) return L.health.database.name;
    return fallback || slug || '';
  }
  function currentDbName() {
    const cur = dbInfo(L.db);
    if (cur && cur.name) return cur.name;
    if (L.health && L.health.database && L.health.database.slug === L.db && L.health.database.name) return L.health.database.name;
    return '';
  }
  function dbNoteText() {
    const n = L.dbNote;
    if (!n || n.slug === L.db) return '';
    return '"' + n.name + '" ' + (n.files ? 'keeps its files; pick it in the Database list to see them.' : 'is still in the Database list.');
  }
  function rememberDb(slug) {
    L.db = slug || (L.storeMode === 'browser' ? '' : 'default');
    try { if (window.localStorage) localStorage.setItem(modeDbKey(), L.db); } catch (e) { /* browser memory off */ }
    /* The database in use opens again after a page refresh. The primary (Master DB) changes only on request. */
  }
  /* Every database and what it holds: name, tags (in use, primary, temp) and source, file and size counts. */
  function renderDbOverview() {
    const ov = $('fc-lib-db-list');
    if (!ov) return;
    const isBrowser = L.storeMode === 'browser';
    ov.innerHTML = (L.dbs || []).map((d) => {
      const tags = [];
      if (d.slug === L.db) tags.push('<span class="fc-lib-usetag on">in use</span>');
      if (isBrowser && d.isDefault) tags.push('<span class="fc-lib-usetag">primary</span>');
      if (d.temp) tags.push('<span class="fc-lib-usetag">temp</span>');
      const ns = Number(d.sources) || 0, nf = Number(d.files) || 0;
      const counts = d.sources != null ? ns + ' source' + (ns === 1 ? '' : 's') + ' · ' + nf.toLocaleString('en-US') + ' file' + (nf === 1 ? '' : 's') + ' · ' + fmtBytes(d.bytes || 0) : '';
      return '<div class="fc-lib-dbrow' + (d.slug === L.db ? ' on' : '') + '"><b>' + esc(d.name) + '</b>' + tags.join('') + (counts ? '<span class="fc-lib-dbcounts">' + counts + '</span>' : '') + '</div>';
    }).join('');
  }
  /* Read fresh counts for the database list. */
  let dbOverviewBusy = false;
  function refreshDbOverview() {
    if (dbOverviewBusy || L.storeMode === 'server') return;
    dbOverviewBusy = true;
    Promise.resolve().then(() => api('/api/databases')).then((data) => {
      dbOverviewBusy = false;
      if (data && Array.isArray(data.databases) && data.databases.length) {
        L.dbs = data.databases.map(dbEntryOut);
        renderDbOverview();
        const sel = $('fc-lib-db');
        if (sel) {
          const isBrowser = L.storeMode === 'browser';
          sel.innerHTML = L.dbs.map((d) => '<option value="' + esc(d.slug) + '">' + esc(d.name) + (isBrowser && d.isDefault && !d.temp ? ' · primary' : '') + (d.sources != null ? ' · ' + (Number(d.sources) || 0) + ' src · ' + (Number(d.files) || 0) + ' files · ' + fmtBytes(d.bytes || 0) : '') + '</option>').join('');
          sel.value = dbInfo(L.db) ? L.db : ((L.dbs.find((d) => d.isDefault) || L.dbs[0] || {}).slug || '');
        }
      }
    }).catch(() => { dbOverviewBusy = false; });
  }
  function renderDatabases() {
    const sel = $('fc-lib-db');
    const cur = dbInfo(L.db);
    const isBrowser = L.storeMode === 'browser';
    if (sel) {
      sel.innerHTML = L.dbs.map((d) => '<option value="' + esc(d.slug) + '">' + esc(d.name) + (isBrowser && d.isDefault && !d.temp ? ' · primary' : '') + (d.sources != null ? ' · ' + (Number(d.sources) || 0) + ' src · ' + (Number(d.files) || 0) + ' files · ' + fmtBytes(d.bytes || 0) : '') + '</option>').join('');
      sel.value = cur ? L.db : ((L.dbs.find((d) => d.isDefault) || L.dbs[0] || {}).slug || '');
    }
    const rm = document.querySelector('[data-action="lib-db-remove"]');
    if (rm) rm.disabled = isBrowser ? Boolean(cur && (cur.isDefault || cur.temp)) : L.db === 'default';
    const rn = document.querySelector('[data-action="lib-db-rename"]');
    if (rn) rn.disabled = isBrowser ? !cur : (L.db === 'default' || !cur);
    const df = document.querySelector('[data-action="lib-db-default"]');
    if (df) df.disabled = !cur || Boolean(cur && cur.isDefault);
    const hint = $('fc-lib-db-hint');
    const note = dbNoteText();
    if (hint) hint.textContent = cur ? (isBrowser
      ? ('Using "' + cur.name + '". Saved in this browser' + (cur.temp ? ' as the Temp store' : (cur.isDefault ? ' as the primary (Master DB)' : '')) + '. Adding a folder saves its files here. ' + (note || 'New database starts empty; earlier databases keep their files.'))
      : ('Using "' + cur.name + '". This browser keeps using it until you change or remove it. Database file: ' + cur.path + (note ? ' ' + note : ''))) : '';
    const addH3 = $('fc-lib-add-h3');
    if (addH3) addH3.textContent = cur ? 'Add a source to "' + cur.name + '"' : 'Add a source';
    const drop = $('fc-lib-dropzone');
    if (drop && cur) drop.innerHTML = isBrowser
      ? 'Drop a folder here to save it into database "' + esc(cur.name) + '".<br>Add folder loads all files; Link folder writes a database file into the folder.'
      : 'Drop a folder here to copy it into database "' + esc(cur.name) + '".<br>The folder tree stays the same.';
    const bh = $('fc-lib-browser-hint');
    if (bh && isBrowser && window.FileCraftBrowser) bh.textContent = cur
      ? ('Saves into database "' + cur.name + '" in this browser (' + window.FileCraftBrowser.tag() + '). Add folder loads every file it can read, also from Desktop, Documents, Downloads and the home folder. Link folder keeps the folder linked on disk (database file inside it, Clean names on disk), but this browser blocks those folders and system folders for linking.')
      : '';
    updateSelBar();
    renderDbOverview();
    if (L.booted) refreshDbOverview();
  }
  async function loadDatabases() {
    const data = await api('/api/databases');
    L.dbs = data.databases || [];
    if (!dbInfo(L.db)) {
      const def = L.dbs.find((d) => d.isDefault) || L.dbs[0];
      rememberDb(def ? def.slug : (L.storeMode === 'browser' ? '' : 'default'));
    }
    renderDatabases();
    window.dispatchEvent(new CustomEvent('fc-library-changed'));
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
  /* ---------- Use database dialog: pick a database to use, with the primary (Master DB) option ---------- */
  async function openUseDialog() {
    if (L.dbBusy || L.uploading) { toast('Wait for the current database action to finish.'); return; }
    try {
      const data = await api('/api/databases');
      L.dbs = data.databases || L.dbs;
      renderDatabases();
      renderUseDialog();
      const m = $('fc-lib-usemodal'); if (m) m.hidden = false;
      const first = m && m.querySelector('[data-action="lib-use-row"]:not([disabled])'); if (first) first.focus();
    } catch (e) { toast('Could not list the databases: ' + (e.message || e)); }
  }
  function closeUseDialog() { const m = $('fc-lib-usemodal'); if (m) m.hidden = true; }
  function renderUseDialog() {
    const list = $('fc-lib-uselist'); if (!list) return;
    const isBrowser = L.storeMode === 'browser';
    const nn = (v) => Number(v || 0).toLocaleString('en-US');
    const primDb = L.dbs.find((d) => (isBrowser ? d.isDefault : d.slug === 'default'));
    const sub = $('fc-lib-use-sub');
    if (sub) sub.textContent = 'In use: ' + (currentDbName() || 'this database') + (isBrowser ? ' · primary (Master DB): ' + ((primDb && primDb.name) || '—') : '');
    const pBox = $('fc-lib-use-primary');
    const pWrap = pBox && pBox.closest ? pBox.closest('label') : null;
    if (pWrap) pWrap.hidden = !isBrowser;
    const err = $('fc-lib-use-err'); if (err) err.textContent = '';
    const rows = L.dbs.slice().sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0) || String(a.name).localeCompare(String(b.name)));
    list.innerHTML = rows.map((d) => {
      const inUse = d.slug === L.db;
      const isPrim = isBrowser ? Boolean(d.isDefault) : d.slug === 'default';
      const meta = typeof d.files === 'number'
        ? nn(d.sources) + ' source' + (Number(d.sources) === 1 ? '' : 's') + ' · ' + nn(d.files) + ' file' + (Number(d.files) === 1 ? '' : 's') + ' · ' + fmtBytes(d.bytes || 0)
        : (Array.isArray(d.sources) ? nn(d.sources.length) + ' source' + (d.sources.length === 1 ? '' : 's') : 'Database on the local server');
      const rowLabel = !inUse ? 'Use' : (isPrim ? 'In use' : 'Make primary');
      return '<div class="fc-lib-userow' + (inUse ? ' on' : '') + '">' +
        '<div class="fc-lib-usemain"><b>' + esc(d.name) + '</b>' +
        (isPrim ? ' <span class="fc-lib-usetag">primary</span>' : '') +
        (inUse ? ' <span class="fc-lib-usetag on">in use</span>' : '') +
        '<small>' + esc(meta) + '</small></div>' +
        '<div class="fc-lib-useacts">' +
        (isBrowser && !isPrim && !inUse ? '<button class="btn sm" type="button" data-action="lib-use-primary" data-slug="' + esc(d.slug) + '" title="Make this database the primary (Master DB) and keep the current database in use.">Make primary</button>' : '') +
        '<button class="btn sm' + (inUse ? '' : ' primary') + '" type="button" data-action="lib-use-row" data-slug="' + esc(d.slug) + '"' + (inUse && (!isBrowser || isPrim) ? ' disabled' : '') + '>' + rowLabel + '</button>' +
        '</div></div>';
    }).join('') || '<p class="fc-lib-hint">No databases yet.</p>';
  }
  async function useDialogPick(slug) {
    if (!slug || L.dbBusy) return;
    const pBox = $('fc-lib-use-primary');
    /* The button on the database in use says Make primary: it always makes that database primary.
       For another database, Use makes it primary only when the box is ticked. */
    const makePrimary = slug === L.db ? true : !(L.storeMode === 'browser' && pBox && !pBox.checked);
    closeUseDialog();
    await switchDatabase(slug, { makePrimary });
  }
  async function useDialogMakePrimary(slug) {
    if (!slug || L.dbBusy || L.storeMode !== 'browser' || !window.FileCraftBrowser) return;
    L.dbBusy = true;
    try {
      await window.FileCraftBrowser.setDefault(slug);
      await loadDatabases();
      renderUseDialog();
      toast('"' + ((dbInfo(slug) || {}).name || slug) + '" is now the primary (Master) database.');
    } catch (e) { const err = $('fc-lib-use-err'); if (err) err.textContent = (e && e.message) || String(e); }
    finally { L.dbBusy = false; }
  }
  async function switchDatabase(slug, opts) {
    const makePrimary = Boolean(opts && opts.makePrimary);
    if (L.dbBusy || !slug) { renderDatabases(); return; }
    if (slug === L.db) {
      if (L.storeMode === 'browser' && makePrimary && window.FileCraftBrowser && L.dbs.some((d) => d.slug === slug && !d.isDefault)) {
        try { await window.FileCraftBrowser.setDefault(slug); await loadDatabases(); toast('"' + ((dbInfo(slug) || {}).name || slug) + '" is now the primary (Master) database.'); }
        catch (e) { toast('Could not make it primary: ' + (e.message || e)); }
      } else renderDatabases();
      return;
    }
    const blocked = dbSwitchBlocked();
    if (blocked) { toast(blocked); renderDatabases(); return; }
    try {
      const out = await switchDatabaseBySlug(slug, { makePrimary });
      const nm = (out && out.name) || slug;
      toast('Using database "' + nm + '". Its files are in the file tree.' + (L.storeMode === 'browser' && makePrimary ? ' It is now the primary (Master) database.' : ''));
    } catch (e) { toast('Could not change database: ' + (e.message || e)); }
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
    const prev = dbInfo(L.db);
    const prevNote = prev ? { slug: prev.slug, name: prev.name, files: L.libs.length > 0 } : null;
    L.dbBusy = true;
    try {
      const out = await api('/api/databases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      rememberDb(out.database.slug);
      L.dbNote = prevNote && prevNote.slug !== out.database.slug ? prevNote : null;
      if (inp) inp.value = '';
      L.landDb = true;
      await refreshAfterDbChange();
      await loadDatabases();
      const note = dbNoteText();
      toast('Created and using database "' + out.database.name + '". It starts empty.' + (note ? ' ' + note : ''));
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
      L.dbNote = null;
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
    /* a server on another machine (the NAS): paths are the server's, typed as \\server\share\folder */
    const remote = !!window.FC_API_REMOTE;
    const pl = $('fc-lib-path-label'); if (pl) pl.textContent = remote ? 'Folder on the server (\\\\server\\share\\folder, as Windows shows it)' : 'Folder path on this computer';
    const pi = $('fc-lib-path'); if (pi) pi.placeholder = remote ? '\\\\NAS\\web\\craft\\data_files\\eBooks' : 'C:\\Users\\you\\Documents';
    if (remote) document.querySelectorAll('#fc-lib-suggest, #fc-lib-suggest + .fc-lib-hint').forEach((el) => { el.hidden = true; });
    const mb = document.querySelector('[data-action="lib-mode"][data-mode="server"]'); if (mb) mb.textContent = remote ? 'Server (NAS)' : 'Local server';
    const ex = $('fc-lib-dbs-explain');
    if (ex) ex.textContent = browser
      ? 'This browser keeps case file temp items in its Temp store (' + (window.FileCraftBrowser ? window.FileCraftBrowser.tag() : 'this browser') + '), shown in the list as Temp — this browser. Files you add to a database save at once. New database makes a new empty database; earlier databases keep their files. Use Save now to save the current database, or Database files… to load, rename, copy or remove database files.'
      : 'Default is for everything. Make a named database, then select files or folders in one database and store them in a 2nd or 3rd. Each copy pulls from the first database; press Pull again on the copy after a rescan. Each database keeps its own sources.';
    const drop = $('fc-lib-dropzone');
    if (drop) drop.innerHTML = browser ? 'Drop a folder here to index it in this browser.<br>Add folder loads all files; Link folder writes a database file into the folder.' : 'Drop a folder here to copy it in.<br>The folder tree stays the same.';
    const pickBtn = document.querySelector('[data-action="lib-pick-folder"]');
    if (pickBtn) pickBtn.hidden = browser;
    const scan = $('fc-lib-scan'); if (scan) scan.textContent = browser ? 'Add folder' : 'Scan folder';
    const bh = $('fc-lib-browser-hint');
    if (bh && window.FileCraftBrowser) bh.textContent = browser ? ('This browser: ' + window.FileCraftBrowser.tag() + '. Add folder loads all files from any folder, also Desktop, Documents, Downloads and the home folder. Link folder keeps the folder linked on disk; this browser blocks those folders and system folders for linking.') : '';
  }
  async function switchMode(next) {
    const mode = next === 'server' ? 'server' : 'browser';
    if (mode === L.storeMode || L.dbBusy || L.uploading) return;
    if (mode === 'server' && !L.serverAvailable) { toast('The local server is not running. Start it, then try Local server again.'); return; }
    L.storeMode = mode;
    try { localStorage.setItem('fc-lib-mode', mode); } catch (e) { /* browser memory off */ }
    L.booted = false; L.bootedMode = ''; L.health = null; L.libs = []; L.activeId = null; L.dbs = []; L.path = ''; L.crumbs = []; L.folders = []; L.browseFiles = []; L.rows = []; L.storage = null;
    stopDlPoll();
    L.dl = { items: [], settings: null, loading: false, loaded: false, timer: 0, err: '', form: { url: '', filename: '', sha256: '', target: '' } };
    resetSelection(); closeText();
    let saved = '';
    try { saved = localStorage.getItem(modeDbKey()) || ''; } catch (e) { saved = ''; }
    L.db = saved || (mode === 'browser' ? '' : 'default');
    if (mode === 'browser' && !L.db && window.FileCraftBrowser && window.FileCraftBrowser.defaultSlug) {
      const master = window.FileCraftBrowser.defaultSlug();
      if (master) L.db = master;
    }
    applyModeUI();
    await openLibrary();
  }
  /* Add folder (browser mode): the classic folder chooser input. It reads every file in the folder tree and is not blocked for Desktop, Documents, Downloads or the home folder. */
  function addBrowserFolderPick() {
    const err = $('fc-lib-add-err'); if (err) err.textContent = '';
    if (L.uploading) { toast('Wait for the current folder scan to finish.'); return; }
    if (L.storeMode !== 'browser' || !window.FileCraftBrowser) return;
    const pick = $('fc-lib-folder'); if (pick) pick.click();
  }
  /* Link folder (browser mode): keeps a handle to the folder on disk, so a database file is written into it and Clean names can rename files there. Chromium blocks some folders for linking (Desktop, Documents, Downloads, home, system folders); Add folder loads those. */
  async function addBrowserFolder() {
    const err = $('fc-lib-add-err'); err.textContent = '';
    if (L.uploading) { toast('Wait for the current folder scan to finish.'); return; }
    if (L.storeMode !== 'browser' || !window.FileCraftBrowser) return;
    if (!window.showDirectoryPicker) {
      err.textContent = 'This browser cannot link a folder on disk. Press Add folder… to load all its files instead.';
      toast('Linking a folder is not available in this browser. Use Add folder… instead.');
      return;
    }
    let handle;
    try { handle = await window.showDirectoryPicker({ id: 'filecraft-library', mode: 'readwrite' }); }
    catch (e) {
      if (e && e.name === 'AbortError') return;
      err.textContent = 'This browser will not link that folder: it blocks Desktop, Documents, Downloads, the home folder and system folders for linking. Press Add folder… instead. It loads all the files it can read.';
      toast('This browser blocked that folder for linking. Press Add folder… to load all its files instead.');
      if (e && (e.name === 'SecurityError' || e.name === 'NotAllowedError')) { const pick = $('fc-lib-folder'); if (pick) pick.click(); }
      return;
    }
    /* An existing FileCraft database file in the folder root? Ask before linking the folder as a new source. */
    let found = null;
    if (typeof window.FileCraftBrowser.readFolderDbFile === 'function') {
      try { found = await window.FileCraftBrowser.readFolderDbFile(handle); } catch (e) { found = null; }
    }
    if (found && found.parsed && found.parsed.kind === 'folder') {
      let folderList = [];
      try { folderList = typeof window.FileCraftBrowser.folderFileList === 'function' ? await window.FileCraftBrowser.folderFileList(handle) : []; } catch (e) { folderList = []; }
      openFoundDialog({ rootName: handle.name, fileName: found.fileName, text: found.text, parsed: found.parsed, entries: null, handle, folderList });
      return;
    }
    await addLinkedFolder(handle);
  }
  async function addLinkedFolder(handle) {
    const err = $('fc-lib-add-err'); err.textContent = '';
    const name = handle.name || 'Folder';
    const dbName = (dbInfo(L.db) || {}).name || 'this browser';
    L.uploading = true;
    err.textContent = 'Reading folder "' + name + '" and making its database file…';
    L.upload = { scan: true, phase: 'reading', name: name, done: 0, total: 0, bytesDone: 0, bytesTotal: 0, indexing: false, current: '' };
    renderProgress();
    announceScan('Reading folder "' + name + '"…');
    let lastDraw = 0;
    const onProgress = (p) => {
      if (!p) return;
      if (p.phase === 'reading') {
        L.upload.phase = 'reading';
        L.upload.done = Number(p.done) || 0; L.upload.total = 0;
        announceScan('Reading folder "' + name + '"… ' + Number(p.done || 0).toLocaleString('en-US') + ' files found');
      } else if (p.phase === 'saving' || p.phase === 'scanning') {
        L.upload.phase = p.phase;
        if (p.total) L.upload.total = p.total;
        if (p.done != null) L.upload.done = p.done;
        announceScan((p.phase === 'scanning' ? 'Scanning "' : 'Saving "') + name + '" to "' + dbName + '"… ' + L.upload.done + ' of ' + L.upload.total + ' files');
      }
      const now = Date.now();
      if (now - lastDraw > 70) { lastDraw = now; renderProgress(); }
    };
    try {
      const lib = await window.FileCraftBrowser.addFolderFromHandle(handle, dbSlug(), onProgress);
      err.textContent = '';
      toast('Added "' + lib.name + '" to database "' + dbName + '"' + (lib.dbFile ? ' · database file ' + lib.dbFile : '') + '.');
      L.activeId = lib.id; L.needLoad = false;
      await refreshLibraries();
      await selectLibrary(lib.id);
    } catch (e) { err.textContent = e.message || String(e); toast('Could not add the folder: ' + (e.message || e)); }
    finally { L.uploading = false; L.upload = null; renderProgress(); announceScan(''); }
  }
  /* ---------- FileCraft database found in a folder root (Add folder / Link folder) ---------- */
  function folderComp(lib, folderList) {
    const map = new Map(folderList.map((x) => [x.rel, x]));
    const dbMap = new Map(lib.files.map((x) => [x.relPath, x]));
    const out = { newCount: 0, newBytes: 0, changedCount: 0, changedBytes: 0, missingCount: 0, missingBytes: 0, folderFiles: folderList.length, folderBytes: 0, dbFiles: lib.files.length, dbBytes: lib.totalBytes || 0 };
    for (const x of folderList) {
      out.folderBytes += x.size || 0;
      const d = dbMap.get(x.rel);
      if (!d) { out.newCount++; out.newBytes += x.size || 0; continue; }
      if ((Number(d.size) || 0) !== (x.size || 0) || Math.abs((Number(d.mtimeMs) || 0) - (x.mtimeMs || 0)) > 2000) { out.changedCount++; out.changedBytes += x.size || 0; }
    }
    for (const d of lib.files) if (!map.has(d.relPath)) { out.missingCount++; out.missingBytes += d.size || 0; }
    return out;
  }
  function openFoundDialog(ctx) {
    if (L.dbBusy || L.uploading) { toast('Wait for the current database action to finish.'); return; }
    const lib = ctx.parsed.libraries[0];
    const folderList = ctx.folderList || (ctx.entries ? ctx.entries.files.map((x) => ({ rel: x.rel, size: x.file.size || 0, mtimeMs: Math.round(x.file.lastModified || 0) })).filter((x) => !/^FileCraft-.*\.filedb\.json$/i.test(x.rel.split('/').pop())) : []);
    L.found = Object.assign({}, ctx, { lib, comp: folderComp(lib, folderList), folderList, stage: 'ask', busy: false });
    renderFoundDialog();
    const m = $('fc-lib-foundmodal'); if (!m) return;
    m.hidden = false;
    const b = m.querySelector('[data-action="lib-found-use"]'); if (b) b.focus();
  }
  function closeFoundDialog() {
    const m = $('fc-lib-foundmodal'); if (m) m.hidden = true;
    L.found = null;
  }
  function renderFoundDialog() {
    const f = L.found; if (!f) return;
    const m = $('fc-lib-foundmodal'); if (!m) return;
    const lib = f.lib, c = f.comp;
    const dbName = currentDbName() || L.db || 'this browser';
    const n = (v) => Number(v || 0).toLocaleString('en-US');
    $('fc-lib-found-err').textContent = '';
    if (f.stage === 'ask') {
      const savedMs = f.parsed.savedAt ? Date.parse(f.parsed.savedAt) : 0;
      $('fc-lib-found-title').textContent = 'FileCraft database found';
      $('fc-lib-found-sub').textContent = f.fileName + (savedMs ? ' · saved ' + fmtDate(savedMs) : '');
      $('fc-lib-found-body').innerHTML =
        '<p><b>This folder has a FileCraft database file in its root.</b> It holds the source <b>' + esc(lib.name) + '</b> with ' + n(c.dbFiles) + ' files (' + fmtBytes(c.dbBytes) + ')' + (savedMs ? ', saved ' + esc(fmtDate(savedMs)) : '') + '.</p>' +
        '<p>Do you wish to use it?</p>' +
        '<p class="fc-lib-hint">The folder now has ' + n(c.folderFiles) + ' files (' + fmtBytes(c.folderBytes) + '). Using the database loads its saved file list, names and sizes into "' + esc(dbName) + '".</p>';
      $('fc-lib-found-acts').innerHTML =
        '<button class="btn sm" type="button" data-action="lib-found-close">Cancel</button>' +
        '<button class="btn sm" type="button" data-action="lib-found-new">Add folder as a new source</button>' +
        '<button class="btn sm primary" type="button" data-action="lib-found-use">Use this database</button>';
      return;
    }
    const canAdd = c.newCount > 0;
    $('fc-lib-found-title').textContent = 'Use database "' + lib.name + '"';
    $('fc-lib-found-sub').textContent = f.fileName + ' → ' + dbName;
    $('fc-lib-found-body').innerHTML =
      '<p><b>Database:</b> ' + n(c.dbFiles) + ' files · ' + fmtBytes(c.dbBytes) + '.<br><b>Folder now:</b> ' + n(c.folderFiles) + ' files · ' + fmtBytes(c.folderBytes) + '.</p>' +
      '<p>New files: <b>' + n(c.newCount) + '</b> (' + fmtBytes(c.newBytes) + ') · Changed: <b>' + n(c.changedCount) + '</b> (' + fmtBytes(c.changedBytes) + ') · Not in the folder now: <b>' + n(c.missingCount) + '</b> (' + fmtBytes(c.missingBytes) + ').</p>' +
      '<label class="fc-lib-found-check"><input type="checkbox" id="fc-lib-found-add"' + (canAdd ? ' checked' : ' disabled') + '> <span><b>Add new files to this database (' + n(c.newCount) + ' new)</b><small>Keeps the saved list, names and sizes. Only files that are not in the database are read and added.</small></span></label>' +
      '<label class="fc-lib-found-check"><input type="checkbox" id="fc-lib-found-rescan"> <span><b>Refresh scan for changes</b><small>Reads the whole folder again: adds new files, updates changed sizes and dates, and drops the ' + n(c.missingCount) + ' file' + (c.missingCount === 1 ? '' : 's') + ' not in the folder now. The scan includes the new files, so the box above is turned off.</small></span></label>' +
      (L.storeMode === 'browser' ? '<label class="fc-lib-found-check"><input type="checkbox" id="fc-lib-found-primary" checked> <span><b>Make "' + esc(dbName) + '" the primary (Master) database</b><small>It opens first on the next page load. The database in use also becomes primary when the page closes.</small></span></label>' : '') +
      '<p class="fc-lib-hint">' + (f.handle
        ? 'The database file ' + esc(f.fileName) + ' in the folder is updated when you press <b>Use database</b>.'
        : 'This browser folder is not linked to disk, so the database file in the folder is not changed. File sizes and files are saved in this browser instead.') + '</p>';
    $('fc-lib-found-acts').innerHTML =
      '<button class="btn sm" type="button" data-action="lib-found-back">Back</button>' +
      '<button class="btn sm" type="button" data-action="lib-found-close">Cancel</button>' +
      '<button class="btn sm primary" type="button" data-action="lib-found-apply">Use database</button>';
  }
  async function foundUseNew() {
    const f = L.found; if (!f) return;
    closeFoundDialog();
    const err = $('fc-lib-add-err'); if (err) err.textContent = '';
    if (f.handle) { await addLinkedFolder(f.handle); return; }
    await uploadEntries(f.rootName || 'Chosen folder', f.entries);
  }
  async function foundApply() {
    const f = L.found; if (!f || f.busy) return;
    if (L.dbBusy || L.uploading) return;
    const addBox = $('fc-lib-found-add'), scanBox = $('fc-lib-found-rescan');
    const rescan = Boolean(scanBox && scanBox.checked);
    const addNew = !rescan && Boolean(addBox && addBox.checked && !addBox.disabled);
    const btn = document.querySelector('#fc-lib-found-acts [data-action="lib-found-apply"]');
    const err = $('fc-lib-found-err');
    f.busy = true; L.dbBusy = true;
    if (btn) { btn.disabled = true; btn.textContent = 'Loading…'; }
    if (err) err.textContent = '';
    try {
      const b = window.FileCraftBrowser;
      const lib = f.handle
        ? await b.useFolderDatabase(f.handle, f.fileName, f.text, dbSlug(), { addNew, rescan })
        : await b.useFolderDatabaseFromFiles((f.entries && f.entries.files) || [], (f.entries && f.entries.dirs) || [], f.rootName, f.text, dbSlug(), { addNew, rescan });
      const loaded = (lib && lib.loaded) || {};
      const fileName = f.fileName, hadHandle = Boolean(f.handle);
      const pBox = $('fc-lib-found-primary');
      const makePrimary = L.storeMode === 'browser' && !(pBox && !pBox.checked);
      const wasDefault = Boolean((dbInfo(L.db) || {}).isDefault);
      const targetName = (dbInfo(L.db) || {}).name || 'This database';
      closeFoundDialog();
      L.activeId = lib.id; L.needLoad = false;
      if (makePrimary && window.FileCraftBrowser) { try { await window.FileCraftBrowser.setDefault(dbSlug()); } catch (e) { /* the file is loaded; the primary stays as it was */ } }
      await refreshLibraries();
      if (makePrimary) await loadDatabases();
      await selectLibrary(lib.id);
      const label = (v) => Number(v || 0).toLocaleString('en-US');
      let msg;
      if (rescan) msg = 'Loaded "' + lib.name + '" from ' + fileName + ' and refreshed the scan: ' + label(loaded.total != null ? loaded.total : lib.fileCount) + ' files' + (loaded.added ? ', ' + label(loaded.added) + ' new' : '') + (loaded.removed ? ', ' + label(loaded.removed) + ' removed' : '') + '.';
      else if (addNew && loaded.added) msg = 'Loaded "' + lib.name + '" from ' + fileName + ': ' + label(loaded.kept) + ' saved files plus ' + label(loaded.added) + ' new ' + (loaded.added === 1 ? 'file' : 'files') + '.';
      else msg = 'Loaded "' + lib.name + '" from ' + fileName + ' (' + label(lib.fileCount) + ' files).';
      if (hadHandle) msg += ' The database file in the folder is updated.';
      if (makePrimary && !wasDefault) msg += ' "' + targetName + '" is now the primary (Master) database.';
      toast(msg);
    } catch (e) {
      if (err) err.textContent = (e && e.message) || String(e);
      toast('Could not use the database file: ' + ((e && e.message) || e));
      if (btn) { btn.disabled = false; btn.textContent = 'Use database'; }
    } finally { f.busy = false; L.dbBusy = false; renderDatabases(); }
  }
  async function addPickedFiles(files) {
    const list = Array.from(files || []);
    if (!list.length) return;
    const entries = { files: list.map((f) => ({ file: f, rel: f.name })), dirs: [] };
    await uploadEntries('Files', entries);
  }
  async function addBrowserFromEntries(sourceName, entries) {
    const err = $('fc-lib-add-err'); err.textContent = '';
    if (L.uploading) { toast('Wait for the current folder scan to finish.'); return; }
    if (!window.FileCraftBrowser) { err.textContent = 'This browser cannot store the library.'; return; }
    const typed = $('fc-lib-name') ? $('fc-lib-name').value.trim() : '';
    const name = typed || sourceName || 'Chosen folder';
    const dbName = (dbInfo(L.db) || {}).name || 'this browser';
    const total = (entries.files || []).length;
    L.uploading = true;
    err.textContent = 'Reading folder "' + name + '" in this browser…';
    L.upload = { scan: true, phase: 'saving', name: name, done: 0, total: total, bytesDone: 0, bytesTotal: 0, indexing: false, current: '' };
    renderProgress();
    announceScan('Reading folder "' + name + '"…');
    let lastDraw = 0;
    const onProgress = (p) => {
      if (!p) return;
      if (p.phase === 'saving' || p.phase === 'scanning') {
        L.upload.phase = p.phase;
        if (p.total) L.upload.total = p.total;
        if (p.done != null) L.upload.done = p.done;
        announceScan((p.phase === 'scanning' ? 'Scanning "' : 'Saving "') + name + '"' + (p.phase === 'saving' ? ' to "' + dbName + '"' : '') + '… ' + L.upload.done + ' of ' + L.upload.total + ' files');
      }
      const now = Date.now();
      if (now - lastDraw > 70) { lastDraw = now; renderProgress(); }
    };
    try {
      const lib = await window.FileCraftBrowser.addFolderFromFiles(name, entries, dbSlug(), onProgress);
      if ($('fc-lib-name')) $('fc-lib-name').value = '';
      err.textContent = '';
      toast('Added "' + lib.name + '" to database "' + dbName + '" (' + lib.fileCount + ' files).' + (lib.skippedDupes ? ' Skipped ' + lib.skippedDupes + ' already there.' : '') + (lib.dbFile ? '' : ' No database file was written into the folder in this mode.'));
      L.activeId = lib.id; L.needLoad = false;
      await refreshLibraries();
      await selectLibrary(lib.id);
    } catch (e) { err.textContent = e.message || String(e); toast('Could not add the folder: ' + (e.message || e)); }
    finally { L.uploading = false; L.upload = null; renderProgress(); announceScan(''); }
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
    if (L.dbBusy) return;
    const cur = dbInfo(L.db); if (!cur) return;
    /* Emptying the Temp store also removes the Temp items from Case files. */
    if (cur.temp) { window.dispatchEvent(new CustomEvent('fc-open-empty-temp')); return; }
    const n = L.libs.length;
    const files = L.libs.reduce((s, l) => s + (Number(l.fileCount) || 0), 0);
    if (!window.confirm('Empty "' + cur.name + '"? ' + (n ? 'Its ' + n + ' source' + (n === 1 ? '' : 's') + ' and ' + files + ' file' + (files === 1 ? '' : 's') + ' are removed from the database. ' : 'It has no sources or files. ') + 'The database stays, and folders and database files on disk do not change.')) return;
    L.dbBusy = true;
    try {
      await emptyDatabase(cur.slug, cur.name);
      toast('Emptied "' + cur.name + '".');
    } catch (e) { toast('Could not empty the database: ' + (e.message || e)); }
    finally { L.dbBusy = false; renderDatabases(); }
  }
  async function setDefaultDb() {
    if (L.storeMode !== 'browser' || L.dbBusy) return;
    const cur = dbInfo(L.db); if (!cur) return;
    L.dbBusy = true;
    try {
      await window.FileCraftBrowser.setDefault(L.db);
      await loadDatabases();
      toast('"' + cur.name + '" is now the Master DB in this browser.');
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
  async function runFirstRunSetup() {
    if (L.storeMode !== 'server' || !L.health || !L.health.firstRun || L.firstRunBusy) return false;
    L.firstRunBusy = true;
    try {
      const out = await api('/api/setup/first-run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (L.health) L.health.firstRun = false;
      if (out.added && out.added.length) {
        const a = out.added[0];
        toast('First setup: added ' + a.name + ' (' + a.path + '). Scanning now.');
        await loadDatabases();
        await refreshLibraries();
        await selectLibrary(Number(a.library.id));
      } else {
        if (out.message) toast(out.message);
        await loadDatabases();
        await refreshLibraries();
      }
      return true;
    } catch (e) {
      await refreshLibraries().catch(() => {});
      return false;
    } finally { L.firstRunBusy = false; }
  }
  async function openLibrary() {
    L.open = true;
    if (L.booting) return;
    if (L.booted && L.health && L.bootedMode === L.storeMode) { try { await loadDatabases(); if (L.health.firstRun) await runFirstRunSetup(); else await refreshLibraries(); if (L.open && L.tab === 'downloads') loadDownloads(); } catch (e) { /* ignore */ } return; }
    L.booting = true;
    L.dbNote = null;
    try {
      L.serverAvailable = await checkServerAvailable();
      /* On a NAS page with a shared FileCraft server, the server is the default (until the person picks). */
      if (L.serverAvailable && window.FC_API_REMOTE && L.storeMode === 'browser' && !(window.localStorage && localStorage.getItem('fc-lib-mode'))) {
        L.storeMode = 'server';
        L.db = (window.localStorage && localStorage.getItem('fc-lib-db')) || 'default';
      }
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
        L.tabsKey = ''; L.landDb = true;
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
      L.tabsKey = ''; L.landDb = true;
      if (h.firstRun) { if (!(await runFirstRunSetup())) await refreshLibraries(); }
      else await refreshLibraries();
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
    stopDlPoll();
    closeText();
    closeFilesModal();
    closePalette(); closeCompareModal(); qpClose();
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
    if (a === 'lib-add-files') { const inp = $('fc-lib-files'); if (inp) inp.click(); return; }
    if (a === 'lib-tab') { setTab(btn.dataset.ltab, true); return; }
    if (a === 'lib-crumb' || a === 'lib-folder') { loadBrowse(btn.dataset.path || '', true); return; }
    if (a === 'lib-nav-back') { navBack(); return; }
    if (a === 'lib-nav-fwd') { navFwd(); return; }
    if (a === 'lib-nav-up') { navUp(); return; }
    if (a === 'lib-sel-all') { selectAllShown(); return; }
    if (a === 'lib-browse-more') { loadBrowse(L.path, false); return; }
    if (a === 'lib-search-more') { loadSearch(false); return; }
    if (a === 'lib-open') { openRow(Number(btn.dataset.id)); return; }
    if (a === 'lib-wtab') { switchTab(btn.dataset.tab); return; }
    if (a === 'lib-wtab-new') { addTab(); return; }
    if (a === 'lib-wtab-close') { closeTab(btn.dataset.tab); return; }
    if (a === 'lib-wtab-pin') { togglePinTab(btn.dataset.tab); return; }
    if (a === 'lib-pin-add') { pinCurrent(); return; }
    if (a === 'lib-pin-open') { openPin(btn.dataset.id); return; }
    if (a === 'lib-pin-del') { hideCtx(); delPin(btn.dataset.id); return; }
    if (a === 'lib-view') { setView(btn.dataset.view); return; }
    if (a === 'lib-qp') { openPreviewFor(Number(btn.dataset.id)); return; }
    if (a === 'lib-qp-close') { qpClose(); return; }
    if (a === 'lib-qp-prev') { qpStep(-1); return; }
    if (a === 'lib-qp-next') { qpStep(1); return; }
    if (a === 'lib-qp-open') { qpOpenCurrent(); return; }
    if (a === 'lib-pal-close') { closePalette(); return; }
    if (a === 'lib-clean-open') { openLibCleanDialog(); return; }
    if (a === 'lib-clean-close') { closeLibClean(); return; }
    if (a === 'lib-clean-run') { runLibClean(); return; }
    if (a === 'lib-cmp-open') { openCompareModal(); return; }
    if (a === 'lib-cmp-close') { closeCompareModal(); return; }
    if (a === 'lib-cmp-run') { runCompare(); return; }
    if (a === 'lib-cmp-select') { compareSelectLeft(); return; }
    if (a === 'lib-text') { openText(Number(btn.dataset.id)); return; }
    if (a === 'lib-text-close') { closeText(); return; }
    if (a === 'lib-text-copy') { copyText(); return; }
    if (a === 'lib-reconnect') { const lib = activeLib(); if (lib && window.FileCraftReconnect) window.FileCraftReconnect(lib); return; }
    if (a === 'lib-treesize') { const lib = activeLib(); if (lib && window.FileCraftTreeSize) window.FileCraftTreeSize.open(lib.id); return; }
    if (a === 'lib-savelist') { const lib = activeLib(); if (lib && window.FileCraftSaveList) window.FileCraftSaveList.open(lib.id); return; }
    if (a === 'lib-rescan') { rescanActive(false); return; }
    if (a === 'lib-ocr') { ocrActive(); return; }
    if (a === 'lib-remove') { removeActive(); return; }
    if (a === 'lib-sctx-open') { hideCtx(); openSource(btn.dataset.id); return; }
    if (a === 'lib-sctx-search') { hideCtx(); searchSource(btn.dataset.id); return; }
    if (a === 'lib-sctx-rescan') { hideCtx(); rescanSource(btn.dataset.id); return; }
    if (a === 'lib-sctx-pull') { hideCtx(); pullSource(btn.dataset.id); return; }
    if (a === 'lib-sctx-pin') { hideCtx(); pinSource(btn.dataset.id); return; }
    if (a === 'lib-sctx-remove') { hideCtx(); askRemoveSource(btn.dataset.id); return; }
    if (a === 'lib-rm-close') { closeRemoveModal(); return; }
    if (a === 'lib-rm-confirm') { doRemoveSource(); return; }
    if (a === 'lib-found-use') { if (L.found) { L.found.stage = 'opts'; renderFoundDialog(); } return; }
    if (a === 'lib-found-back') { if (L.found) { L.found.stage = 'ask'; renderFoundDialog(); } return; }
    if (a === 'lib-found-close') { closeFoundDialog(); return; }
    if (a === 'lib-found-new') { foundUseNew(); return; }
    if (a === 'lib-found-apply') { foundApply(); return; }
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
    if (a === 'lib-browser-add') { addBrowserFolderPick(); return; }
    if (a === 'lib-browser-link') { addBrowserFolder(); return; }
    if (a === 'lib-db-use-open') { openUseDialog(); return; }
    if (a === 'lib-use-close') { closeUseDialog(); return; }
    if (a === 'lib-use-row') { useDialogPick(btn.dataset.slug); return; }
    if (a === 'lib-use-primary') { useDialogMakePrimary(btn.dataset.slug); return; }
    if (a === 'lib-db-save') { saveBrowserDb(); return; }
    if (a === 'lib-db-clear') { clearBrowserDb(); return; }
    if (a === 'lib-db-default') { setDefaultDb(); return; }
    if (a === 'lib-files-open') { openFilesModal(); return; }
    if (a === 'lib-files-close') { closeFilesModal(); return; }
    if (a === 'lib-files-import') { const inp = $('fc-lib-files-input'); if (inp) inp.click(); return; }
    if (a === 'lib-files-newdb') { fmOpenBuilder('new'); return; }
    if (a === 'lib-fm-addfolders') { fmOpenBuilder('add', btn.dataset.slug); return; }
    if (a === 'lib-fm-bpath-add') { fmBuilderAddPath(); return; }
    if (a === 'lib-fm-bpath-del') { fmBuilderDelPath(Number(btn.dataset.idx)); return; }
    if (a === 'lib-fm-bsave') { fmBuilderSave(); return; }
    if (a === 'lib-fm-bcancel') { fmCloseBuilder(); return; }
    if (a === 'lib-fm-copy') { fmCopy(btn.dataset.slug); return; }
    if (a === 'lib-fm-savefile') { fmFolderFile('save', btn); return; }
    if (a === 'lib-fm-renamefile') { fmFolderFile('rename', btn); return; }
    if (a === 'lib-fm-delfile') { fmFolderFile('delete', btn); return; }
    if (a === 'lib-fm-loadfile') { fmFolderFile('load', btn); return; }
    if (a === 'lib-an-path') { L.an.path = btn.dataset.path || ''; L.anCompare = null; loadAnalysis(); return; }
    if (a === 'lib-an-open') { openRow(Number(btn.dataset.id)); return; }
    if (a === 'lib-an-apply') {
      L.an.minMB = $('fc-lib-an-min') ? $('fc-lib-an-min').value : '';
      L.an.maxMB = $('fc-lib-an-max') ? $('fc-lib-an-max').value : '';
      L.an.olderDays = $('fc-lib-an-days') ? $('fc-lib-an-days').value : '';
      L.an.ext = $('fc-lib-an-ext') ? $('fc-lib-an-ext').value : '';
      L.an.exclude = $('fc-lib-an-excl') ? $('fc-lib-an-excl').value : '';
      L.anCompare = null;
      loadAnalysis();
      return;
    }
    if (a === 'lib-an-clear') {
      L.an = { path: L.an.path || '', minMB: '', maxMB: '', olderDays: '', ext: '', exclude: '' };
      L.anCompare = null;
      loadAnalysis();
      return;
    }
    if (a === 'lib-an-snap-save') { analyzeSnapSave(); return; }
    if (a === 'lib-an-snap-del') { analyzeSnapDelete(Number(btn.dataset.id)); return; }
    if (a === 'lib-an-compare') { analyzeCompare(); return; }
    if (a === 'lib-an-report') {
      const rep = analysisReportHTML();
      if (rep && downloadText('filecraft-space-report.html', rep, 'text/html;charset=utf-8')) toast('Saved the space report.');
      return;
    }
    if (a === 'lib-dl-add') { dlAdd(); return; }
    if (a === 'lib-dl-save-settings') { dlSaveSettings(); return; }
    if (a === 'lib-dl-pause') { dlAction('pause', Number(btn.dataset.id)); return; }
    if (a === 'lib-dl-resume') { dlAction('resume', Number(btn.dataset.id)); return; }
    if (a === 'lib-dl-retry') { dlAction('retry', Number(btn.dataset.id)); return; }
    if (a === 'lib-dl-cancel') { dlAction('cancel', Number(btn.dataset.id)); return; }
    if (a === 'lib-dl-remove') { dlAction('remove', Number(btn.dataset.id)); return; }
  }

  function initCatalog() {
    document.addEventListener('click', onActionClick);
    window.addEventListener('fc-library-open', openLibrary);
    window.addEventListener('fc-undone', (e) => {
      const k = e.detail && e.detail.kind;
      if (!L.open || (k !== 'clean' && k !== 'dbfile') || e.detail.db !== L.db) return;
      L.activeWasBusy = false;
      refreshLibraries().then(loadActive).catch(() => {});
    });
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
        const shift = Boolean(L.selShift);
        L.selShift = false;
        if (shift && L.selAnchorKey) {
          /* Shift+click: select or clear the range from the last checkbox to this one. */
          const scope = t.closest('#fc-lib-body') || document;
          const rows = Array.from(scope.querySelectorAll('[data-lib-id][data-rel-path][data-row-type]'));
          const elKey = (el) => selKey({ libraryId: Number(el.dataset.libId), type: el.dataset.rowType === 'folder' ? 'folder' : 'file', relPath: el.dataset.relPath });
          const b = rows.indexOf(t.closest('[data-lib-id][data-rel-path][data-row-type]'));
          const a = rows.findIndex((el) => elKey(el) === L.selAnchorKey);
          if (a >= 0 && b >= 0) {
            const lo = Math.min(a, b), hi = Math.max(a, b);
            for (let i = lo; i <= hi; i++) {
              const el = rows[i];
              const it = { libraryId: Number(el.dataset.libId), type: el.dataset.rowType === 'folder' ? 'folder' : 'file', relPath: el.dataset.relPath };
              if (t.checked) L.sel.set(selKey(it), it); else L.sel.delete(selKey(it));
            }
          } else if (t.checked) L.sel.set(selKey(item), item); else L.sel.delete(selKey(item));
        } else {
          if (t.checked) L.sel.set(selKey(item), item); else L.sel.delete(selKey(item));
          L.selAnchorKey = selKey(item);
        }
        syncChecks(); updateSelBar();
      } else if (t.id === 'fc-lib-sel-db') {
        L.selTo = t.value;
      } else if (t.id === 'fc-lib-bsort') {
        setBrowseSort(t.value);
      }
    });
    document.addEventListener('input', (e) => {
      const t = e.target;
      if (t && t.id === 'fc-lib-fq' && L.open) { L.fq = t.value || ''; renderBrowse(); }
    });
    const libRoot = document.getElementById('fc-library');
    if (libRoot) {
      libRoot.addEventListener('contextmenu', (e) => {
        if (!L.open) return;
        const src = e.target.closest && e.target.closest('#fc-lib-sources button.fc-lib-src');
        if (src) {
          e.preventDefault();
          const id = Number(src.dataset.id) || 0;
          showSourceCtx(e.clientX, e.clientY, id > 0 ? L.libs.find((l) => l.id === id) || null : null);
          return;
        }
        const pinRow = e.target.closest && e.target.closest('#fc-lib-pins .fc-lib-pinrow');
        if (pinRow) { e.preventDefault(); showPinCtx(e.clientX, e.clientY, pinRow); return; }
        const row = e.target.closest && e.target.closest('.fc-lib-row[data-lib-id]');
        if (!row) return;
        e.preventDefault();
        const nameEl = row.querySelector('.fc-lib-name');
        showCtx(e.clientX, e.clientY, {
          libraryId: Number(row.dataset.libId), type: row.dataset.rowType === 'folder' ? 'folder' : 'file',
          relPath: row.dataset.relPath, name: (nameEl ? nameEl.textContent : row.dataset.relPath).trim(),
        });
      });
      libRoot.addEventListener('mousedown', (e) => {
        const cb = e.target.closest && e.target.closest('input[data-action="lib-sel"]');
        if (cb) L.selShift = e.shiftKey;
      });
      libRoot.addEventListener('dblclick', (e) => {
        if (!L.open) return;
        if (e.target.closest && e.target.closest('button, input, a, select, label, .fc-lib-rowacts')) return;
        const row = e.target.closest && e.target.closest('.fc-lib-row[data-lib-id], .fc-lib-card[data-lib-id]');
        if (!row) return;
        if (row.dataset.rowType === 'folder') { loadBrowse(row.dataset.relPath || '', true); return; }
        const openBtn = row.querySelector('[data-action="lib-open"]');
        if (openBtn && openBtn.dataset.id) openRow(Number(openBtn.dataset.id));
      });
    }
    window.addEventListener('resize', hideCtx);
    window.addEventListener('scroll', hideCtx, true);
    document.addEventListener('keydown', (e) => {
      if (!L.open) return;
      const tag = (e.target && e.target.tagName) || '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(e.target && e.target.isContentEditable);
      const libOpen = Boolean(L.open && $('fc-library') && !$('fc-library').hidden);
      if (e.key === 'Escape') {
        const useEl = $('fc-lib-usemodal');
        if (useEl && !useEl.hidden) { closeUseDialog(); return; }
        const foundEl = $('fc-lib-foundmodal');
        if (foundEl && !foundEl.hidden) { closeFoundDialog(); return; }
        const rmEl = $('fc-lib-rmmodal');
        if (rmEl && !rmEl.hidden) { closeRemoveModal(); return; }
        const ctxEl = $('fc-lib-ctx');
        if (ctxEl && !ctxEl.hidden) { hideCtx(); return; }
        if (!libOpen) return;
        if (tag === 'INPUT' && e.target.id === 'fc-lib-fq') { if (L.fq) { e.target.value = ''; L.fq = ''; renderBrowse(); } return; }
        if (!typing && L.sel.size) { resetSelection(); return; }
        return;
      }
      if (!libOpen || typing || L.pal.open || L.qp.open || L.tab !== 'browse') return;
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); navBack(); return; }
        if (e.key === 'ArrowRight') { e.preventDefault(); navFwd(); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); navUp(); return; }
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key || '').toLowerCase() === 'a') {
        e.preventDefault();
        selectAllShown();
      }
    });
    const dbSel = $('fc-lib-db');
    if (dbSel) dbSel.addEventListener('change', () => switchDatabase(dbSel.value));
    const dbName = $('fc-lib-db-name');
    if (dbName) dbName.addEventListener('input', () => { const err = $('fc-lib-db-err'); if (err) err.textContent = ''; });

    const scanBtn = $('fc-lib-scan');
    if (scanBtn) scanBtn.addEventListener('click', addScanSource);
    const browseBtn = $('fc-lib-browse');
    if (browseBtn) browseBtn.addEventListener('click', browseServer);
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
      else { const err = $('fc-lib-add-err'); if (err) err.textContent = 'That folder has no files the browser can read.'; }
    });
    const filesPick = $('fc-lib-files');
    if (filesPick) filesPick.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (files.length) addPickedFiles(files);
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
    const fmModal = $('fc-lib-filesmodal');
    if (fmModal) fmModal.addEventListener('mousedown', (e) => { if (e.target === fmModal) closeFilesModal(); });
    const fmInput = $('fc-lib-files-input');
    if (fmInput) fmInput.addEventListener('change', fmImportChange);
    const wt = $('fc-lib-worktabs');
    if (wt) {
      wt.addEventListener('dblclick', (e) => { const main = e.target.closest && e.target.closest('.fc-lib-wtab-main'); if (main) renameTab(main.dataset.tab); });
      wt.addEventListener('dragstart', (e) => {
        const tab = e.target.closest && e.target.closest('.fc-lib-wtab'); if (!tab) return;
        L.dragTab = tab.dataset.tabId || ''; tab.classList.add('drag');
        if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', L.dragTab); } catch (err) { /* ignore */ } }
      });
      wt.addEventListener('dragover', (e) => { if (!L.dragTab) return; const tab = e.target.closest && e.target.closest('.fc-lib-wtab'); if (tab) e.preventDefault(); });
      wt.addEventListener('drop', (e) => { if (!L.dragTab) return; const tab = e.target.closest && e.target.closest('.fc-lib-wtab'); if (!tab) return; e.preventDefault(); reorderTab(L.dragTab, tab.dataset.tabId || ''); L.dragTab = ''; });
      wt.addEventListener('dragend', () => { document.querySelectorAll('.fc-lib-wtab.drag').forEach((x) => x.classList.remove('drag')); L.dragTab = ''; });
    }
    const palInp = $('fc-lib-pal-q');
    if (palInp) {
      palInp.addEventListener('input', () => {
        L.pal.q = palInp.value; L.pal.active = 0; clearTimeout(L.pal.timer);
        L.pal.timer = setTimeout(() => { if (L.pal.open) refreshPalette(); }, 130);
      });
      palInp.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); if (L.pal.items.length) { L.pal.active = (L.pal.active + 1) % L.pal.items.length; renderPalette(); } }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (L.pal.items.length) { L.pal.active = (L.pal.active - 1 + L.pal.items.length) % L.pal.items.length; renderPalette(); } }
        else if (e.key === 'Enter') { e.preventDefault(); runPaletteItem(L.pal.items[L.pal.active]); }
        else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
      });
    }
    const palList = $('fc-lib-pal-list');
    if (palList) palList.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-pal]'); if (!b) return; runPaletteItem(L.pal.items[Number(b.dataset.pal)]); });
    const palModal = $('fc-lib-palette'); if (palModal) palModal.addEventListener('mousedown', (e) => { if (e.target === palModal) closePalette(); });
    const qpModal = $('fc-lib-qp'); if (qpModal) qpModal.addEventListener('mousedown', (e) => { if (e.target === qpModal) qpClose(); });
    const cmpModal = $('fc-lib-cmpmodal'); if (cmpModal) cmpModal.addEventListener('mousedown', (e) => { if (e.target === cmpModal) closeCompareModal(); });
    const cleanModal = $('fc-lib-cleanmodal'); if (cleanModal) cleanModal.addEventListener('mousedown', (e) => { if (e.target === cleanModal) closeLibClean(); });
    const rmModal = $('fc-lib-rmmodal'); if (rmModal) rmModal.addEventListener('mousedown', (e) => { if (e.target === rmModal) closeRemoveModal(); });
    const useModal = $('fc-lib-usemodal'); if (useModal) useModal.addEventListener('mousedown', (e) => { if (e.target === useModal) closeUseDialog(); });
    const foundModal = $('fc-lib-foundmodal');
    if (foundModal) {
      foundModal.addEventListener('mousedown', (e) => { if (e.target === foundModal) closeFoundDialog(); });
      foundModal.addEventListener('change', (e) => {
        const t = e.target;
        if (!t || !L.found || L.found.stage !== 'opts') return;
        const addBox = $('fc-lib-found-add');
        if (t.id === 'fc-lib-found-rescan' && addBox) {
          if (t.checked) { addBox.checked = false; addBox.disabled = true; }
          else { addBox.disabled = L.found.comp.newCount <= 0; addBox.checked = L.found.comp.newCount > 0; }
        }
      });
    }
    document.querySelectorAll('input[name="fc-lib-clean-mode"]').forEach((r) => r.addEventListener('change', () => { if (L.clean && r.checked) { L.clean.mode = r.value === 'words' ? 'words' : 'letters'; saveCleanPrefs({ mode: L.clean.mode }); L.clean.plan = []; planLibClean(); } }));
    const libForceBox = $('fc-lib-clean-force'); if (libForceBox) libForceBox.addEventListener('change', () => { if (L.clean && L.clean.mode === 'words' && L.clean.canWords) { L.clean.force = !!libForceBox.checked; saveCleanPrefs({ force: L.clean.force }); L.clean.plan = []; planLibClean(); } });
    const libShortBox = $('fc-lib-clean-short'); if (libShortBox) libShortBox.addEventListener('change', () => { if (L.clean) { L.clean.short = !!libShortBox.checked; saveCleanPrefs({ short: L.clean.short }); L.clean.plan = []; planLibClean(); } });
    const libCleanBody = $('fc-lib-clean-body');
    if (libCleanBody) libCleanBody.addEventListener('change', (e) => {
      const c = L.clean, t = e.target;
      if (!c || c.busy || !t) return;
      if (t.id === 'fc-lib-clean-all') {
        const on = !!t.checked;
        for (const r of c.plan || []) r.checked = on;
        rememberLibTicks();
        renderLibClean();
        return;
      }
      if (t.dataset && t.dataset.libTick !== undefined) {
        const r = (c.shown || c.plan || [])[Number(t.dataset.libTick)];
        if (!r) return;
        r.checked = !!t.checked;
        rememberLibTicks();
        renderLibClean();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (!L.open) return;
      const shortcut = (e.altKey && (e.code === 'Space' || e.key === ' ')) || ((e.ctrlKey || e.metaKey) && !e.shiftKey && String(e.key || '').toLowerCase() === 'k');
      if (shortcut) { e.preventDefault(); if (L.pal.open) closePalette(); else openPalette(); return; }
      if (L.pal.open) { if (e.key === 'Escape') { e.preventDefault(); closePalette(); } return; }
      if (L.qp.open) {
        if (e.key === 'Escape' || e.code === 'Space') { e.preventDefault(); qpClose(); return; }
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); qpStep(1); return; }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); qpStep(-1); return; }
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Space') {
        const t = e.target; const tag = t && t.tagName;
        if (t && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable)) return;
        const row = t && t.closest ? t.closest('.fc-lib-row, .fc-lib-card') : null;
        const nameBtn = row && t.matches && t.matches('.fc-lib-name button[data-action="lib-open"]') ? t : null;
        if (nameBtn && row.dataset && row.dataset.rowType !== 'folder') { e.preventDefault(); openPreviewFor(Number(nameBtn.dataset.id)); }
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !e.target) return;
      if (e.target.id === 'fc-dl-url') { e.preventDefault(); dlAdd(); }
      else if (e.target.id === 'fc-fm-bpath') { e.preventDefault(); fmBuilderAddPath(); }
      else if (e.target.id === 'fc-fm-dbname') { e.preventDefault(); fmBuilderSave(); }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (tm && !tm.hidden) closeText();
        if (L.filesOpen) closeFilesModal();
        if (L.pal.open) closePalette();
        if (L.qp.open) qpClose();
        if (cmpModal && !cmpModal.hidden) closeCompareModal();
      }
    });
    renderViewBtns();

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
  window.FileCraftCatalog = { state: L, refreshLibraries, openLibrary, dbSummary: currentDbSummary, addFolderToCurrentDb, addFolderHandleToCurrentDb, addFolderToDb, addFolderHandleToDb, listDatabases, createDatabaseAndUse, switchDatabaseBySlug, landContent, tempList, tempPut, tempUpdate, tempDelete, tempClear, tempDbName, emptyDatabase, exportDatabaseCopy, removeStoredCopy, removeStoredRecord };
})();
