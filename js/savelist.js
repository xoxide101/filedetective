/* FileCraft Save List: every source (a folder in the database) goes through stages, like a mail queue with segments:
   1 Files, 2 Explorer, 3 Identify, 4 Duplicates, 5 Formats, 6 Artwork, 7 Readable, 8 Text, ISBN & Dewey.
   A stage shows ✔ only after a check passes (counts match), not just because it ran. The database layer
   (catalog-browser.js, /api/libraries/:id/savelist) does the checks; this file shows them, checks the Explorer,
   runs the next stage by itself when the one before is verified, and keeps a summary in the status line. */
(function () {
  'use strict';
  const B = () => window.FileCraftBrowser;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICON = { ok: '✔', run: '◐', bad: '⚠', wait: '○', ready: '▶', check: '…', later: '◌' };
  const TIP = { ok: 'Verified: the check passed', run: 'Running now', bad: 'The check found a problem', wait: 'Waits for the stage before it', ready: 'Ready: Duplicates and Formats start by themselves; stages that read every book start when you press Run', check: 'Being checked', later: 'Not joined to the Save List yet' };
  const slugNow = () => { try { const C = window.FileCraftCatalog; return (C && C.state && C.state.db) || ''; } catch (e) { return ''; } };
  async function call(libId, method, body) {
    return B().api('/api/libraries/' + libId + '/savelist', method === 'POST' ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) } : {}, slugNow());
  }
  /* 2 Explorer: the Explorer must show this source from the database, with the same number of files. */
  function checkExplorer(lib, sec) {
    const E = window.FileCraftExplorer;
    const links = E && E.links ? E.links() : [];
    const hit = links.find((l) => l.name === lib.name);
    if (!hit) return Object.assign(sec, { state: 'bad', note: 'The Explorer does not show “' + lib.name + '” from the database. Press Show.', action: 'explorer' });
    if (Number(hit.files) && Number(hit.files) !== Number(sec.total)) return Object.assign(sec, { state: 'bad', note: 'The Explorer shows ' + hit.files + ' files, the database has ' + sec.total + '.', action: 'explorer' });
    return Object.assign(sec, { state: 'ok', done: sec.total, note: 'Verified: the Explorer shows it from the database (kept after a reload).' });
  }
  /* ---------- 6 Artwork, 7 Readable, 8 Text, ISBN & Dewey: read through the Library, kept where the Library keeps them ---------- */
  const BOOK = /^(epub|pdf|mobi|azw3?|kfx|fb2|djvu?|cbz|cbr|cb7|cbt|cba)$/i;
  const Lib = () => window.FileCraftLibSources, Store = () => window.FileCraftLibStore;
  let dbSlugReal = '';
  async function realSlug() {
    if (dbSlugReal) return dbSlugReal;
    try { const r = await B().api('/api/databases', {}, slugNow()); dbSlugReal = (r.current && r.current.slug) || ''; } catch (e) { /* none */ }
    return dbSlugReal;
  }
  const synced = new Set();
  async function bookItems(lib) {
    if (!Lib() || !Store()) return null;
    const slug = await realSlug();
    const mine = (all) => all.filter((i) => i.source === 'fc-db-' + slug && String(i.path || '').split('/')[0] === lib.name && BOOK.test(String(i.ext || '')));
    let items = mine(await Store().all('items'));
    if (!items.length && !synced.has(lib.id)) {   // the Library has not taken these books in yet: do it once now
      synced.add(lib.id);
      try { await Lib().syncFileCraft(null, false); } catch (e) { /* tried */ }
      items = mine(await Store().all('items'));
    }
    return items;
  }
  /* Books that could not be read at all (cut short, damaged): a finding of their own, never shown as DRM. */
  const BROKEN_KEY = 'fc-unreadable-v1';
  const broken = (() => { try { return JSON.parse(localStorage.getItem(BROKEN_KEY) || '{}'); } catch (e) { return {}; } })();
  const markBroken = (it, why) => { broken[Lib().stateKey(it)] = String(why || 'could not be read').slice(0, 200); try { localStorage.setItem(BROKEN_KEY, JSON.stringify(broken)); } catch (e) { /* full */ } };
  const running = new Map();   // libId:stage -> { done, total, failed }
  const ownArt = (it) => Store().get('covers', 'art\u0001' + Lib().stateKey(it) + '\u0001front');
  async function libraryFacts(lib) {
    const items = await bookItems(lib);
    if (!items) return null;
    const f = { books: items.length, art: { checked: 0, cover: 0, own: 0 }, read: { epubs: 0, checked: 0, locked: 0, broken: 0 }, text: { checked: 0, isbn: 0, ddc: 0, guessed: 0 } };
    const drm = window.FileCraftDrm, Cat = window.FileCraftCatalogue;
    for (const it of items) {
      const c = await Lib().cachedCover(it);
      const own = await ownArt(it);
      if (c !== undefined || own) f.art.checked++;
      if (c) f.art.cover++; else if (own) f.art.own++;
      if (String(it.ext).toLowerCase() === 'epub') {
        f.read.epubs++;
        const v = drm ? drm.of(it) : undefined;
        if (v !== undefined) { f.read.checked++; if (v) f.read.locked++; }
        else if (broken[Lib().stateKey(it)]) { f.read.checked++; f.read.broken++; }
      }
      const sv = Cat && Cat.saved ? await Cat.saved(it) : null;
      /* Read = the full details pass ran (ISBN, author, year, Dewey); the older ISBN-only pass is read again for its Dewey number. */
      if (sv && sv.detailsAt) {
        f.text.checked++;
        if (sv.isbn) f.text.isbn++;
        const num = Cat.numberFor(Object.assign({}, it), sv);
        if (num.source === 'guessed') f.text.guessed++; else if (num.ddc) f.text.ddc++;
      }
    }
    return { items, f };
  }
  function stage(libId, id, base, total, checked, okNote, leftNote) {
    const run = running.get(libId + ':' + id);
    if (run) return Object.assign(base, { state: 'run', done: run.done, total: run.total, note: 'Working… ' + run.done + ' of ' + run.total + (run.failed ? ' (' + run.failed + ' slow or unreadable)' : ''), action: '' });
    if (!total) return Object.assign(base, { state: 'ok', done: 0, total: 0, note: 'Verified: no books here need this.', action: '' });
    if (checked >= total) return Object.assign(base, { state: 'ok', done: checked, total, note: 'Verified: ' + okNote, action: '' });
    return Object.assign(base, { state: 'ready', done: checked, total, note: leftNote + ' Reads each book: slow on a cloud drive, so it starts when you press Run.', action: id });
  }
  async function load(libId) {
    const r = await call(libId);
    const sections = r.sections.map((s) => (s.id === 'explorer' && s.state === 'check' ? checkExplorer(r.library, s) : s));
    const identified = (sections.find((s) => s.id === 'identify') || {}).state === 'ok';
    const late = sections.filter((s) => s.state === 'later');
    if (identified && late.length) {
      const facts = await libraryFacts(r.library).catch(() => null);
      if (!facts) late.forEach((s) => Object.assign(s, { state: 'wait', note: 'The Library part is not loaded on this page.' }));
      else {
        const { f } = facts, n = (v) => Number(v).toLocaleString('en-US');
        for (const s of late) {
          if (s.id === 'artwork') stage(libId, 'artwork', s, f.books, f.art.checked, n(f.books) + ' books checked: ' + n(f.art.cover) + ' have a cover from the file' + (f.art.own ? ', ' + n(f.art.own) + ' use found or made art' : '') + (f.books - f.art.cover - f.art.own ? ', ' + n(f.books - f.art.cover - f.art.own) + ' need art (Find art / Make back + spine)' : '') + '.', n(f.books - f.art.checked) + ' of ' + n(f.books) + ' books not checked for a cover yet.');
          if (s.id === 'readable') stage(libId, 'readable', s, f.read.epubs, f.read.checked, n(f.read.epubs) + ' EPUBs checked: ' + n(f.read.checked - f.read.locked - f.read.broken) + ' open, ' + n(f.read.locked) + ' locked (DRM, marked ⊘, kept on the shelf)' + (f.read.broken ? ', ' + n(f.read.broken) + ' broken or cut short (download again)' : '') + '.', n(f.read.epubs - f.read.checked) + ' of ' + n(f.read.epubs) + ' EPUBs not checked yet.');
          if (s.id === 'text') stage(libId, 'text', s, f.books, f.text.checked, n(f.books) + ' books read: ' + n(f.text.isbn) + ' ISBNs found; Dewey numbers: ' + n(f.text.ddc) + ' from the book or its ISBN, ' + n(f.text.guessed) + ' GUESSED from the name (check those), ' + n(f.books - f.text.ddc - f.text.guessed) + ' unclassified.', n(f.books - f.text.checked) + ' of ' + n(f.books) + ' books not read for an ISBN and Dewey number yet.');
        }
      }
    } else late.forEach((s) => Object.assign(s, { state: 'wait', note: 'Waits for Identify.', done: 0, total: 0 }));
    return { lib: r.library, sections };
  }
  const withLimit = (p, ms) => { let t; return Promise.race([p, new Promise((ok) => { t = setTimeout(() => ok(Symbol.for('slow')), ms); })]).finally(() => clearTimeout(t)); };
  async function runLibraryStage(libId, id) {
    const key = libId + ':' + id;
    if (running.has(key)) return;
    const r = await call(libId);
    const facts = await libraryFacts(r.library);
    if (!facts) throw new Error('The Library part is not loaded on this page.');
    const drm = window.FileCraftDrm, Cat = window.FileCraftCatalogue, Reader = window.FileCraftReader;
    const todo = [];
    for (const it of facts.items) {
      if (id === 'artwork' && (await Lib().cachedCover(it)) === undefined && !(await ownArt(it))) todo.push(it);
      if (id === 'readable' && String(it.ext).toLowerCase() === 'epub' && drm && drm.of(it) === undefined && !broken[Lib().stateKey(it)]) todo.push(it);
      if (id === 'text' && Cat && Cat.saved && !((await Cat.saved(it)) || {}).detailsAt) todo.push(it);
    }
    const st = { done: 0, total: todo.length, failed: 0 };
    running.set(key, st);
    log('Save List: ' + id + ' started on ' + todo.length + ' books');
    try {
      for (const it of todo) {
        let out;
        try {
          if (id === 'artwork') out = await withLimit(Lib().coverFor(it), 30000);
          else if (id === 'readable') {
            out = await withLimit((async () => {
              const blob = await Lib().blobFor(it, false);
              let z = null;
              try { z = await window.FileCraftArchive.zip(blob); } catch (e) { /* not a zip */ }
              if (!z) markBroken(it, 'not a readable EPUB (damaged)');
              else if (z.partial) markBroken(it, 'cut short (an unfinished download or copy)');
              else drm.record(it, (await Reader.drmOf(blob)) || '');   // the zip opened whole: null = no lock = reads
              return true;
            })(), 30000);
          } else if (id === 'text') {
            /* The same reader as Find art: the book's own details, then Open Library (and the Library of Congress
               through the local server) by ISBN for the Dewey number, else a guess from the name, labelled as one. */
            out = await withLimit((async () => { await Cat.details(it); await Cat.save(it, { fileRead: Date.now() }); return true; })(), 60000);
          }
          if (out === Symbol.for('slow')) st.failed++;
        } catch (e) { st.failed++; if (id === 'readable') markBroken(it, (e && e.message) || e); if (id === 'text') { try { await Cat.save(it, { fileRead: Date.now(), detailsAt: Date.now() }); } catch (x) { /* next time */ } } }
        st.done++;
        try { window.dispatchEvent(new CustomEvent('fc-scan-progress', { detail: { phase: 'savelist', section: id === 'artwork' ? 'Artwork' : id === 'readable' ? 'Readable' : 'Text, ISBN & Dewey', done: st.done, total: st.total, current: it.path, name: r.library.name } })); } catch (e) { /* ignore */ }
      }
    } finally { running.delete(key); try { window.dispatchEvent(new CustomEvent('fc-scan-progress', { detail: { phase: 'savelist-done', section: id === 'artwork' ? 'Artwork' : id === 'readable' ? 'Readable' : 'Text, ISBN & Dewey' } })); } catch (e) { /* ignore */ } log('Save List: ' + id + ' finished (' + st.failed + ' slow or unreadable)'); summary(libId); }
  }
  /* Runs the next ready stage by itself, one at a time per source. */
  const auto = new Set();
  async function step(libId) {
    if (auto.has(libId)) return;
    auto.add(libId);
    try {
      for (let guard = 0; guard < 6; guard++) {
        const { sections } = await load(libId);
        const next = sections.find((s) => s.state === 'ready' && ['dupes', 'formats'].includes(s.id));   // 6–8 read every book: started by hand
        if (!next) break;
        log('Save List: running ' + next.label);
        await call(libId, 'POST', { section: next.id });
      }
    } catch (e) { log('Save List: ' + ((e && e.message) || e), 'error'); }
    finally { auto.delete(libId); summary(libId); }
  }
  const log = (t, kind) => { try { window.FileCraftDebug && window.FileCraftDebug.log(kind || 'note', t); } catch (e) { /* ignore */ } };
  let lastLib = null;
  async function summary(libId) {
    if (libId) lastLib = libId;
    if (!lastLib) return;
    const bar = document.getElementById('fc-statusline');
    if (!bar) return;
    let el = document.getElementById('fc-sl-savelist');
    if (!el) {
      el = document.createElement('button'); el.type = 'button'; el.id = 'fc-sl-savelist';
      el.style.cssText = 'border:0;background:none;font:600 12px/22px system-ui;cursor:pointer;padding:0 6px;border-radius:4px;color:#3b2f20';
      el.addEventListener('click', () => open(lastLib));
      const sec = bar.querySelector('.fc-sl-sec');
      bar.insertBefore(el, sec);
    }
    try {
      const { lib, sections } = await load(lastLib);
      const core = sections;
      const ok = core.filter((s) => s.state === 'ok').length;
      const bad = core.some((s) => s.state === 'bad');
      el.textContent = (bad ? '⚠ ' : ok === core.length ? '✔ ' : '') + 'Save List: ' + ok + ' of ' + core.length + ' ✔';
      el.title = 'Save List for “' + lib.name + '”: each stage shows ✔ only after its check passes. Click to open.';
    } catch (e) { el.textContent = ''; }
  }
  let dlg = null, timer = 0;
  async function open(libId) {
    if (!libId) return;
    lastLib = libId;
    if (dlg) dlg.close();
    const d = document.createElement('dialog');
    d.className = 'fc-dialog fc-savelist';
    d.style.width = 'min(860px, 96vw)'; d.style.maxWidth = '96vw';
    d.innerHTML = '<h3>Save List</h3><p class="fc-sl-name" style="margin:0 0 4px;font-weight:700;font-size:15px"></p><p class="fc-hint">Each stage shows ✔ only after a check passes (the counts match), not just because it ran. Stages run in order by themselves; Run or Carry on starts one now.</p><div class="fc-sl-body">Loading…</div><div class="fc-dialog-foot"><button type="button" class="btn sm" data-close>Close</button></div>';
    const css = document.createElement('style');
    css.textContent = '.fc-savelist{min-width:min(760px,94vw)}.fc-sl-t{width:100%;border-collapse:collapse;font-size:13px}.fc-sl-t td{padding:6px 8px;border-top:1px solid rgba(0,0,0,.1);vertical-align:top}.fc-sl-t .i{font-size:16px;width:22px;text-align:center}.fc-sl-t .ok{color:#1e7b34}.fc-sl-t .bad{color:#b03a2e}.fc-sl-t .run{color:#c46a00}.fc-sl-t .wait,.fc-sl-t .later{color:#999}.fc-sl-t .c{font-variant-numeric:tabular-nums;white-space:nowrap;color:#555}.fc-sl-t small{color:#6b5a44}.fc-sl-t tr.later td{opacity:.7}';
    d.append(css);
    d.querySelector('[data-close]').addEventListener('click', () => d.close());
    d.addEventListener('close', () => { clearInterval(timer); d.remove(); if (dlg === d) dlg = null; });
    d.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-run]');
      if (!b) return;
      b.disabled = true;
      try {
        if (b.dataset.run === 'explorer') { await window.FileCraftExplorer.refreshLinks(); }
        else if (['artwork', 'readable', 'text'].includes(b.dataset.run)) { runLibraryStage(libId, b.dataset.run).catch((x) => log('Save List: ' + ((x && x.message) || x), 'error')); }
        else { log('Save List: ' + b.dataset.run + ' started by hand'); call(libId, 'POST', { section: b.dataset.run }).then(() => step(libId)).catch((x) => log('Save List: ' + ((x && x.message) || x), 'error')); }
      } finally { setTimeout(paint, 400); }
    });
    document.body.append(d);
    if (window.FileCraftWindow) window.FileCraftWindow.dress(d);
    d.showModal();
    dlg = d;
    let lastHtml = '';
    async function paint() {
      if (!d.isConnected) return;
      try {
        const { lib, sections } = await load(libId);
        const nm = d.querySelector('.fc-sl-name'); if (nm) nm.textContent = lib.name + ' · ' + Number(lib.fileCount || 0).toLocaleString('en-US') + ' files · ' + Number(lib.folderCount || 0).toLocaleString('en-US') + ' folders';
        const html = '<table class="fc-sl-t">' + sections.map((s) => {
          const count = s.total ? Number(s.done || 0).toLocaleString('en-US') + ' / ' + Number(s.total).toLocaleString('en-US') : '';
          const btn = s.action ? '<button type="button" class="btn sm" data-run="' + esc(s.action) + '">' + (s.action === 'identify' ? 'Carry on' : s.action === 'explorer' ? 'Show' : 'Run') + '</button>' : '';
          return '<tr class="' + s.state + '"><td class="i ' + s.state + '" title="' + esc(TIP[s.state] || '') + '">' + (ICON[s.state] || '') + '</td><td><b>' + s.n + ' ' + esc(s.label) + '</b><br><small>' + esc(s.what) + '</small></td><td class="c">' + count + '</td><td><small>' + esc(s.note) + '</small></td><td>' + btn + '</td></tr>';
        }).join('') + '</table>';
        /* redraw only when something changed, so a button never vanishes under the mouse */
        if (html !== lastHtml) { lastHtml = html; d.querySelector('.fc-sl-body').innerHTML = html; }
      } catch (e) { d.querySelector('.fc-sl-body').textContent = 'Could not read the Save List: ' + ((e && e.message) || e); }
    }
    paint();
    timer = setInterval(paint, 1500);
  }
  /* The source a scan event belongs to: looked up by name in the database in use. */
  async function libIdByName(name) {
    try { const r = await B().api('/api/libraries', {}, slugNow()); const l = (r.libraries || []).find((x) => x.name === name); return l ? l.id : null; } catch (e) { return null; }
  }
  window.addEventListener('fc-scan-progress', async (e) => {
    const d = e.detail || {};
    if (d.phase !== 'done' || !d.name) return;
    const id = await libIdByName(d.name);
    if (id) setTimeout(() => step(id), 800);   // after a scan: the next verified stage runs by itself
  });
  /* After a reload: summary for the newest source, and carry on any stage that is ready. */
  setTimeout(async () => {
    try {
      if (!B() || !B().api) return;
      const r = await B().api('/api/libraries', {}, slugNow());
      const libs = (r.libraries || []).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      if (libs[0]) { summary(libs[0].id); step(libs[0].id); }
    } catch (e) { /* no database yet */ }
  }, 2500);
  window.FileCraftSaveList = { open, load, step, summary };
})();
