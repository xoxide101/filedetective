/* FileCraft Tree size: a TreeSize-style look at one source in the database (every file, used or unused).
   Folder view: the folder tree, biggest first, each folder with a size bar (share of its parent), size, file count.
   File view: every file in one list, sortable by name, folder, type, size or date, with search.
   Reads only from the database (/api/libraries/:id/names); nothing on disk is touched. */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const size = (b) => { b = Number(b) || 0; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; } return (i ? b.toFixed(b >= 100 ? 0 : 1) : b) + ' ' + u[i]; };
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const date = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : '');
  const slugNow = () => { try { const C = window.FileCraftCatalog; return (C && C.state && C.state.db) || ''; } catch (e) { return ''; } };

  /* Folder sizes: every file adds its bytes to its folder and to every folder above it. */
  function buildTree(lib, folders, files) {
    const node = (rel, name) => ({ rel, name, bytes: 0, files: 0, own: [], kids: [] });
    const root = node('', lib.name);
    const map = new Map([['', root]]);
    const ensure = (rel) => {
      if (map.has(rel)) return map.get(rel);
      const i = rel.lastIndexOf('/');
      const parent = ensure(i >= 0 ? rel.slice(0, i) : '');
      const n = node(rel, rel.slice(i + 1));
      parent.kids.push(n); map.set(rel, n);
      return n;
    };
    for (const f of folders) ensure(f.relPath);
    for (const f of files) {
      const n = ensure(f.folderRel || '');
      n.own.push(f);
      for (let rel = f.folderRel || ''; ; ) {
        const m = map.get(rel); m.bytes += f.size || 0; m.files++;
        if (!rel) break;
        const i = rel.lastIndexOf('/'); rel = i >= 0 ? rel.slice(0, i) : '';
      }
    }
    const sortDeep = (n) => { n.kids.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name)); n.own.sort((a, b) => (b.size || 0) - (a.size || 0)); n.kids.forEach(sortDeep); };
    sortDeep(root);
    return root;
  }

  async function open(libId) {
    const B = window.FileCraftBrowser;
    const d = document.createElement('dialog');
    d.className = 'fc-dialog fc-treesize';
    d.style.width = 'min(1100px, 97vw)'; d.style.maxWidth = '97vw';
    d.innerHTML = '<h3>Tree size</h3>'
      + '<div class="fc-ts-top"><b class="fc-ts-name">Loading…</b>'
      + '<span class="fc-ts-tabs"><button type="button" class="btn sm is-on" data-view="folders" title="Folders, biggest first, with the share of their parent">Folder view</button><button type="button" class="btn sm" data-view="files" title="Every file in one list: sort and search">File view</button><button type="button" class="btn sm" data-view="types" title="Space used by each file type (extension)">Types</button></span>'
      + '<input type="search" class="fc-ts-q" placeholder="Search names and folders…" hidden>'
      + '<label class="fc-ts-f" title="Show the files inside each folder too"><input type="checkbox" class="fc-ts-own"> files in folders</label></div>'
      + '<div class="fc-ts-body"></div>'
      + '<div class="fc-dialog-foot"><small class="fc-ts-foot"></small> '
      + (document.querySelector('[data-action="lib-clean-open"]') ? '<button type="button" class="btn sm" data-clean title="Rename files and folders to safe English names (Russian, Spanish, Chinese, Japanese…), with a preview first">Clean names / English…</button> ' : '')
      + '<button type="button" class="btn sm" data-close>Close</button></div>';
    const css = document.createElement('style');
    css.textContent = '.fc-ts-top{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px}.fc-ts-name{font-size:15px}.fc-ts-tabs{display:flex;gap:4px}.fc-ts-tabs .is-on{background:#8a3b12;color:#fff}.fc-ts-q{flex:1;min-width:180px;padding:4px 8px}'
      + '.fc-ts-body{max-height:68vh;overflow:auto;border:1px solid rgba(0,0,0,.12);border-radius:6px;background:#fffdf8}'
      + '.fc-ts-row{display:grid;grid-template-columns:minmax(220px,1fr) 180px 80px 80px 60px;gap:8px;align-items:center;padding:3px 8px;border-bottom:1px solid rgba(0,0,0,.05);font-size:12.5px;cursor:default}'
      + '.fc-ts-row:hover{background:rgba(138,59,18,.06)}.fc-ts-n{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.fc-ts-tw{display:inline-block;width:14px;cursor:pointer;color:#8a3b12;user-select:none}'
      + '.fc-ts-bar{height:10px;background:rgba(0,0,0,.07);border-radius:3px;overflow:hidden}.fc-ts-bar i{display:block;height:100%;background:linear-gradient(90deg,#c46a00,#8a3b12)}.fc-ts-file .fc-ts-bar i{background:#b9a88c}'
      + '.fc-ts-r{text-align:right;font-variant-numeric:tabular-nums;color:#555}.fc-ts-head{position:sticky;top:0;background:#f3ead9;font-weight:700;z-index:1}.fc-ts-head span{cursor:pointer}'
      + '.fc-ts-frow{display:grid;grid-template-columns:minmax(200px,1.2fr) minmax(160px,1fr) 60px 80px 90px;gap:8px;padding:3px 8px;border-bottom:1px solid rgba(0,0,0,.05);font-size:12.5px}.fc-ts-frow:hover{background:rgba(138,59,18,.06)}.fc-ts-dup{color:#b03a2e;font-weight:700}';
    d.append(css);
    d.querySelector('[data-close]').addEventListener('click', () => d.close());
    d.addEventListener('close', () => d.remove());
    document.body.append(d);
    if (window.FileCraftWindow) window.FileCraftWindow.dress(d);
    d.showModal();

    let data;
    try { data = await B.api('/api/libraries/' + libId + '/names', {}, slugNow()); }
    catch (e) { d.querySelector('.fc-ts-body').textContent = 'Could not read this source: ' + ((e && e.message) || e); return; }
    const lib = data.library, files = data.files || [], folders = data.folders || [];
    const root = buildTree(lib, folders, files);
    d.querySelector('.fc-ts-name').textContent = lib.name + ' · ' + size(root.bytes) + ' · ' + num(files.length) + ' files · ' + num(folders.length) + ' folders';
    const body = d.querySelector('.fc-ts-body'), q = d.querySelector('.fc-ts-q'), ownBox = d.querySelector('.fc-ts-own'), foot = d.querySelector('.fc-ts-foot');
    const openSet = new Set(['']);
    let view = 'folders', sortBy = 'size', sortDir = -1, shown = 500;

    function folderRows() {
      const out = ['<div class="fc-ts-row fc-ts-head"><span>Name</span><span>Share of parent</span><span class="fc-ts-r">Size</span><span class="fc-ts-r">Files</span><span class="fc-ts-r">%</span></div>'];
      const walk = (n, depth, parentBytes) => {
        const pct = parentBytes ? n.bytes / parentBytes : 1;
        const has = n.kids.length || (ownBox.checked && n.own.length);
        const isOpen = openSet.has(n.rel);
        out.push('<div class="fc-ts-row" data-rel="' + esc(n.rel) + '" title="' + esc(n.rel || lib.name) + '"><span class="fc-ts-n" style="padding-left:' + depth * 16 + 'px"><span class="fc-ts-tw">' + (has ? (isOpen ? '▾' : '▸') : '') + '</span>📁 ' + esc(n.name) + '</span>'
          + '<span class="fc-ts-bar"><i style="width:' + (pct * 100).toFixed(1) + '%"></i></span><span class="fc-ts-r">' + size(n.bytes) + '</span><span class="fc-ts-r">' + num(n.files) + '</span><span class="fc-ts-r">' + (pct * 100).toFixed(1) + '</span></div>');
        if (!isOpen) return;
        n.kids.forEach((k) => walk(k, depth + 1, n.bytes));
        if (ownBox.checked) n.own.forEach((f) => {
          const p = n.bytes ? (f.size || 0) / n.bytes : 0;
          out.push('<div class="fc-ts-row fc-ts-file" title="' + esc(f.relPath) + '"><span class="fc-ts-n" style="padding-left:' + ((depth + 1) * 16 + 14) + 'px">' + (f.dup ? '<span class="fc-ts-dup" title="This file has a copy (Save List › Duplicates)">⧉ </span>' : '') + esc(f.name) + '</span><span class="fc-ts-bar"><i style="width:' + (p * 100).toFixed(1) + '%"></i></span><span class="fc-ts-r">' + size(f.size) + '</span><span class="fc-ts-r"></span><span class="fc-ts-r">' + (p * 100).toFixed(1) + '</span></div>');
        });
      };
      walk(root, 0, 0);
      return out.join('');
    }
    function fileRows() {
      const needle = q.value.trim().toLowerCase();
      let list = needle ? files.filter((f) => f.relPath.toLowerCase().includes(needle)) : files.slice();
      const key = { name: (f) => f.name.toLowerCase(), folder: (f) => (f.folderRel || '').toLowerCase(), type: (f) => (f.ext || '').toLowerCase(), size: (f) => f.size || 0, date: (f) => f.mtime || 0 }[sortBy];
      list.sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * sortDir; });
      const total = list.reduce((t, f) => t + (f.size || 0), 0);
      foot.textContent = num(list.length) + ' files · ' + size(total) + (needle ? ' matching “' + q.value.trim() + '”' : '') + (list.length > shown ? ' · showing the first ' + num(shown) : '');
      const arrow = (k) => (sortBy === k ? (sortDir < 0 ? ' ▼' : ' ▲') : '');
      const head = '<div class="fc-ts-frow fc-ts-head"><span data-sort="name">Name' + arrow('name') + '</span><span data-sort="folder">Folder' + arrow('folder') + '</span><span data-sort="type">Type' + arrow('type') + '</span><span data-sort="size" class="fc-ts-r">Size' + arrow('size') + '</span><span data-sort="date" class="fc-ts-r">Date' + arrow('date') + '</span></div>';
      const rows = list.slice(0, shown).map((f) => '<div class="fc-ts-frow" title="' + esc(f.relPath) + '"><span class="fc-ts-n">' + (f.dup ? '<span class="fc-ts-dup" title="This file has a copy (Save List › Duplicates)">⧉ </span>' : '') + esc(f.name) + '</span><span class="fc-ts-n">' + esc(f.folderRel || '(top)') + '</span><span>' + esc((f.ext || '').toUpperCase()) + '</span><span class="fc-ts-r">' + size(f.size) + '</span><span class="fc-ts-r">' + date(f.mtime) + '</span></div>').join('');
      const more = list.length > shown ? '<div style="padding:8px;text-align:center"><button type="button" class="btn sm" data-more>Show ' + num(Math.min(500, list.length - shown)) + ' more</button></div>' : '';
      return head + rows + more;
    }
    /* Types: every extension with its file count, space used and share of the whole source. */
    function typeRows() {
      const by = new Map();
      for (const f of files) {
        const k = (f.ext || '(none)').toLowerCase();
        const t = by.get(k) || { ext: k, n: 0, bytes: 0, kind: f.kind || '' };
        t.n++; t.bytes += f.size || 0; by.set(k, t);
      }
      const list = Array.from(by.values()).sort((a, b) => b.bytes - a.bytes || b.n - a.n);
      foot.textContent = num(list.length) + ' file types · ' + size(root.bytes) + ' in all. Press a type to list its files in File view.';
      const head = '<div class="fc-ts-row fc-ts-head"><span>Type</span><span>Share of the source</span><span class="fc-ts-r">Size</span><span class="fc-ts-r">Files</span><span class="fc-ts-r">%</span></div>';
      return head + list.map((t) => {
        const p = root.bytes ? t.bytes / root.bytes : 0;
        return '<div class="fc-ts-row" data-type="' + esc(t.ext) + '" title="List every .' + esc(t.ext) + ' file"><span class="fc-ts-n"><b>' + esc(t.ext.toUpperCase()) + '</b> <small style="color:#888">' + esc(t.kind) + '</small></span><span class="fc-ts-bar"><i style="width:' + (p * 100).toFixed(1) + '%"></i></span><span class="fc-ts-r">' + size(t.bytes) + '</span><span class="fc-ts-r">' + num(t.n) + '</span><span class="fc-ts-r">' + (p * 100).toFixed(1) + '</span></div>';
      }).join('');
    }
    function paint() {
      q.hidden = view !== 'files';
      ownBox.parentElement.hidden = view !== 'folders';
      if (view === 'folders') foot.textContent = 'Biggest first. ▸ opens a folder; the bar is its share of the folder above.';
      body.innerHTML = view === 'folders' ? folderRows() : view === 'types' ? typeRows() : fileRows();
    }
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-clean]')) { d.close(); const b = document.querySelector('[data-action="lib-clean-open"]'); if (b) b.click(); return; }
      const v = e.target.closest('[data-view]');
      if (v) { view = v.dataset.view; d.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('is-on', b === v)); shown = 500; paint(); return; }
      const s = e.target.closest('[data-sort]');
      if (s) { if (sortBy === s.dataset.sort) sortDir = -sortDir; else { sortBy = s.dataset.sort; sortDir = sortBy === 'size' || sortBy === 'date' ? -1 : 1; } paint(); return; }
      if (e.target.closest('[data-more]')) { shown += 500; paint(); return; }
      const ty = e.target.closest('.fc-ts-row[data-type]');
      if (ty) { view = 'files'; q.value = '.' + (ty.dataset.type === '(none)' ? '' : ty.dataset.type); d.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('is-on', b.dataset.view === 'files')); sortBy = 'size'; sortDir = -1; shown = 500; paint(); return; }
      const row = e.target.closest('.fc-ts-row[data-rel]');
      if (row && !row.classList.contains('fc-ts-head')) { const rel = row.dataset.rel; if (openSet.has(rel)) openSet.delete(rel); else openSet.add(rel); paint(); }
    });
    q.addEventListener('input', () => { shown = 500; paint(); });
    ownBox.addEventListener('change', paint);
    paint();
  }
  (typeof window !== 'undefined' ? window : globalThis).FileCraftTreeSize = { open, buildTree };
  if (typeof module !== 'undefined' && module.exports) module.exports = { buildTree };
})();
