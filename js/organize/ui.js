/* Organize music: pick or drop a folder, say what it is, preview the new layout, then move files.
   Moves happen only after Preview and a confirmation, never overwrite, and can be undone. */
(function () {
  'use strict';
  const Org = window.FileCraftOrganize;
  if (!Org) return;
  const STORE_KEY = 'fc.organize.v1';
  const DB_NAME = 'filecraft-organize';
  const MAX_FILES = 20000;
  const SHOW_ROWS = 500;
  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const canPick = () => typeof window.showDirectoryPicker === 'function';

  const S = { src: null, root: null, type: 'mixed', into: false, roles: {}, categories: {}, plan: null, busy: false, cfgCat: 'discographies', journal: null, changesOnly: true };
  let store = loadStore();
  let el = null;

  function loadStore() {
    let v = {};
    try { v = JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { v = {}; }
    return { config: Org.cleanConfig(v.config), presets: (Array.isArray(v.presets) ? v.presets : []).filter((p) => p && p.name).map((p) => ({ name: String(p.name).slice(0, 60), config: Org.cleanConfig(p.config) })).slice(0, 30) };
  }
  function saveStore() { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { say('Settings could not be saved in this browser.'); } }

  /* ---------- remembered music folder and undo journal ---------- */
  function idb(mode, fn) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(DB_NAME, 1);
      open.onupgradeneeded = () => open.result.createObjectStore('kv');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result, tx = db.transaction('kv', mode), req = fn(tx.objectStore('kv'));
        tx.oncomplete = () => { db.close(); resolve(req && req.result); };
        tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }
  const kvGet = (k) => idb('readonly', (s) => s.get(k)).catch(() => null);
  const kvSet = (k, v) => idb('readwrite', (s) => s.put(v, k)).catch(() => null);

  async function allowWrite(handle) {
    if (!handle || !handle.queryPermission) return true;
    const o = { mode: 'readwrite' };
    return (await handle.queryPermission(o)) === 'granted' || (await handle.requestPermission(o)) === 'granted';
  }

  /* ---------- reading folders ---------- */
  async function walkHandle(dir, prefix, out) {
    for await (const h of dir.values()) {
      if (out.length >= MAX_FILES) return;
      if (h.name.startsWith('.')) continue;
      if (h.kind === 'directory') await walkHandle(h, prefix + h.name + '/', out);
      else out.push({ path: prefix + h.name, handle: h });
    }
  }
  async function walkEntry(dirEntry, prefix, out) {
    const reader = dirEntry.createReader();
    for (;;) {
      const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
      if (!batch.length) return;
      for (const e of batch) {
        if (out.length >= MAX_FILES) return;
        if (e.name.startsWith('.')) continue;
        if (e.isDirectory) await walkEntry(e, prefix + e.name + '/', out);
        else out.push({ path: prefix + e.name, file: await new Promise((ok, no) => e.file(ok, no)) });
      }
    }
  }
  /* Tags and real codec of every audio file, a few at a time. */
  async function readAll(list) {
    const A = window.FileCraftAlbums;
    let next = 0, done = 0;
    const work = async () => {
      while (next < list.length) {
        const f = list[next++];
        f.tags = {}; f.lossless = false;
        if (Org.AUDIO.test(f.path)) {
          try {
            const file = f.file || await f.handle.getFile();
            f.tags = await A.readFileTags(file);
            f.lossless = await Org.isLossless(file, f.path);
          } catch (e) { f.unreadable = true; }
        }
        if (++done % 50 === 0) say('Reading tags: ' + done + ' of ' + list.length + '…');
      }
    };
    await Promise.all(Array.from({ length: 6 }, work));
  }

  function guessType(name, files) {
    const n = String(name || '').toLowerCase().trim();
    const tops = new Set(files.filter((f) => f.path.indexOf('/') >= 0).map((f) => f.path.split('/')[0].toLowerCase()));
    const c = store.config;
    if ([c.lossless, c.lossy].some((g) => tops.has(g.toLowerCase()))) return 'root';
    if (n === 'discographies') return 'discographies';
    if (/ - discography$|\bdiscography\b/.test(n)) return 'artist';
    if (/^(record |music )?labels$/.test(n)) return 'labels';
    if (/ - music labels$/.test(n)) return 'label';
    for (const cat of Org.CATEGORIES) if (cat.id !== 'unsorted' && n === c.categories[cat.id].folder.toLowerCase()) return cat.id;
    return 'mixed';
  }

  /* source: { name, handle?, entry?, files? } */
  async function setSource(source) {
    if (S.busy) return;
    S.busy = true;
    try {
      say('Reading “' + source.name + '”…');
      let files = [];
      if (source.handle) await walkHandle(source.handle, '', files);
      else if (source.files) files = source.files.filter((f) => !/(^|\/)\./.test(f.path)).slice(0, MAX_FILES);
      else if (source.entry) await walkEntry(source.entry, '', files);
      await readAll(files);
      S.src = { name: source.name, handle: source.handle || null, files };
      S.type = source.type || guessType(source.name, files);
      S.roles = {}; S.categories = {}; S.plan = null;
      S.into = S.type !== 'root' && !!S.root && S.type === 'mixed';
      const audio = files.filter((f) => Org.AUDIO.test(f.path)).length;
      say(audio + ' audio and ' + (files.length - audio) + ' other files.' + (files.length >= MAX_FILES ? ' Only the first ' + MAX_FILES + ' files were read.' : '') + ' Check “This folder is”, then press Preview.');
    } catch (e) {
      say('Could not read the folder: ' + e.message);
    } finally { S.busy = false; render(); }
  }

  async function pickSource() {
    if (!canPick()) { el.querySelector('#fc-org-input').click(); return; }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      await setSource({ name: handle.name, handle });
    } catch (e) { if (e.name !== 'AbortError') say('Could not open the folder: ' + e.message); }
  }
  async function pickRoot() {
    try {
      S.root = await window.showDirectoryPicker({ mode: 'readwrite', id: 'fc-music-root' });
      await kvSet('root', S.root);
      S.plan = null; S.into = true;
      say('Music folder: ' + S.root.name);
    } catch (e) { if (e.name !== 'AbortError') say('Could not open the folder: ' + e.message); }
    render();
  }
  async function createSkeleton() {
    if (!S.root) { await pickRoot(); if (!S.root) return; }
    if (!(await allowWrite(S.root))) { say('Edit access was not allowed.'); return; }
    const dirs = Org.skeleton(store.config);
    if (!window.confirm('Create ' + dirs.length + ' folders inside “' + S.root.name + '”? Folders that already exist are left as they are.\n\n' + dirs.join('\n'))) return;
    try {
      for (const d of dirs) {
        let h = S.root;
        for (const seg of d.split('/')) h = await h.getDirectoryHandle(seg, { create: true });
      }
      say('Folder layout is ready in “' + S.root.name + '”.');
    } catch (e) { say('Could not create the folders: ' + e.message); }
  }
  async function checkRoot() {
    if (!S.root) { await pickRoot(); if (!S.root) return; }
    if (!(await allowWrite(S.root))) { say('Edit access was not allowed.'); return; }
    await setSource({ name: S.root.name, handle: S.root, type: 'root' });
    await preview();
  }

  /* ---------- preview ---------- */
  async function preview() {
    if (!S.src || S.busy) return;
    if (S.into && !S.root) { say('Choose your music folder first.'); return; }
    S.busy = true;
    try {
      let outside = false, prefix = '', existing = [];
      if (S.into) {
        const rel = S.src.handle ? await S.root.resolve(S.src.handle) : null;
        if (rel) prefix = rel.join('/');
        else {
          outside = true;
          if (S.src.handle && await S.src.handle.resolve(S.root)) throw new Error('The music folder is inside the picked folder. Choose a music folder outside it, or rename inside this folder.');
        }
        say('Reading your music folder…');
        const list = [];
        await walkHandle(S.root, '', list);
        if (list.length >= MAX_FILES) throw new Error('The music folder has more than ' + MAX_FILES + ' files. Check it one part at a time (pick Lossless/Albums, for example, and rename inside it).');
        existing = list.map((f) => f.path);
      }
      S.plan = Org.plan({ files: S.src.files, name: S.src.name, type: S.type, into: S.into, outside, prefix, existing, config: store.config, roles: S.roles, categories: S.categories });
      S.plan.into = S.into;
      const n = counts();
      say(n.move + ' to move or rename, ' + n.ok + ' already in place, ' + n.unsure + ' unsure, ' + n.conflict + ' name clashes.');
    } catch (e) {
      S.plan = null;
      say('Preview failed: ' + e.message);
    } finally { S.busy = false; render(); }
  }
  function counts() {
    const n = { move: 0, ok: 0, unsure: 0, conflict: 0, skip: 0 };
    for (const r of S.plan.rows) {
      if (Org.isMoving(r)) n.move++;
      if (r.status !== 'move') n[r.status]++;
    }
    return n;
  }

  /* ---------- apply and undo ---------- */
  const dirsOfPath = (p) => { const s = p.split('/'); s.pop(); return s; };
  /* A move needs a stop in a temporary folder when its new name is still taken by a file that moves,
     or when a folder changes only in capitals (Windows and macOS see both as one folder). */
  function needsStaging(row, sources) {
    if (row.inRoot && sources.has(row.to.toLowerCase())) return true;
    if (!row.inRoot) return false;
    const a = dirsOfPath(row.from), b = dirsOfPath(row.to);
    for (let i = 0; i < a.length && i < b.length; i++) {
      if (a[i].toLowerCase() !== b[i].toLowerCase()) return false;
      if (a[i] !== b[i]) return true;
    }
    return false;
  }
  async function runPhase(job, steps) {
    const Tw = window.FileCraftTagWrite;
    const done = [];
    job.phases.push(done);
    for (const s of steps) {
      try {
        await Tw.moveFileBetween(job[s.fromDir], s.from, job[s.toDir], s.to);
        done.push(s);
      } catch (e) { job.errors.push(s.label + ': ' + e.message); }
      if (done.length % 25 === 1) await kvSet('journal', job);
      if ((done.length + job.errors.length) % 20 === 0) say('Moving files: ' + done.length + ' of ' + steps.length + '…');
    }
    for (const key of ['src', 'dst']) await Tw.removeEmptyDirs(job[key], done.filter((s) => s.fromDir === key).map((s) => dirsOfPath(s.from).join('/')), job.keep);
    await kvSet('journal', job);
  }
  async function apply() {
    if (!S.plan || S.busy || !S.src.handle) return;
    const rows = S.plan.rows.filter((r) => Org.isMoving(r));
    if (!rows.length) return;
    const src = S.src.handle, dst = S.plan.into ? S.root : S.src.handle;
    if (!(await allowWrite(src)) || !(await allowWrite(dst))) { say('Edit access was not allowed. Nothing was moved.'); return; }
    if (!window.confirm('Move or rename ' + rows.length + ' files' + (S.plan.into ? ' into “' + dst.name + '”' : ' inside “' + src.name + '”') + '?\n\nNo file is overwritten. You can undo this with “Undo last run”.')) return;
    S.busy = true;
    const job = { when: Date.now(), src, dst, phases: [], errors: [], keep: S.plan.into ? Org.skeleton(store.config) : [] };
    try {
      const sources = new Set(rows.filter((r) => r.inRoot).map((r) => r.from.toLowerCase()));
      const tmp = '.fc-organize-' + job.when.toString(36);
      const first = [], second = [];
      rows.forEach((r, i) => {
        const fromDir = r.inRoot ? 'dst' : 'src';
        if (!needsStaging(r, sources)) { second.push({ fromDir, from: r.from, toDir: 'dst', to: r.to, label: r.from }); return; }
        const hold = tmp + '/' + i + '/' + r.from.split('/').pop();
        first.push({ fromDir, from: r.from, toDir: 'dst', to: hold, label: r.from });
        second.push({ fromDir: 'dst', from: hold, toDir: 'dst', to: r.to, label: r.from });
      });
      if (first.length) await runPhase(job, first);
      const held = new Set(job.phases[0] && first.length ? job.phases[0].map((s) => s.to) : []);
      await runPhase(job, second.filter((s) => !s.from.startsWith(tmp + '/') || held.has(s.from)));
      S.journal = job;
      const moved = job.phases[job.phases.length - 1].length;
      say(moved + ' files moved or renamed.' + (job.errors.length ? ' ' + job.errors.length + ' failed: ' + job.errors.slice(0, 5).join(' · ') : ''));
    } catch (e) {
      S.journal = job;
      say('Stopped: ' + e.message + ' Press “Undo last run” to put files back.');
    }
    S.plan = null;
    await rescan();
    S.busy = false;
    render();
  }
  async function rescan() {
    if (!S.src || !S.src.handle) return;
    const files = [];
    try { await walkHandle(S.src.handle, '', files); const keep = $('#fc-org-msg').textContent; await readAll(files); say(keep); S.src.files = files; }
    catch (e) { S.src = null; }
  }
  async function undo() {
    const Tw = window.FileCraftTagWrite;
    const job = S.journal || await kvGet('journal');
    if (!job || S.busy) { if (!job) say('There is nothing to undo.'); return; }
    if (!(await allowWrite(job.src)) || !(await allowWrite(job.dst))) { say('Edit access was not allowed.'); return; }
    const total = job.phases.reduce((n, p) => n + p.length, 0);
    if (!window.confirm('Undo the run from ' + new Date(job.when).toLocaleString() + '? Files go back to their old names and folders.')) return;
    S.busy = true;
    const errors = [];
    let back = 0;
    for (const phase of job.phases.slice().reverse()) {
      for (const s of phase.slice().reverse()) {
        try { await Tw.moveFileBetween(job[s.toDir], s.to, job[s.fromDir], s.from); back++; }
        catch (e) { errors.push(s.from + ': ' + e.message); }
      }
      for (const key of ['src', 'dst']) await Tw.removeEmptyDirs(job[key], phase.filter((s) => s.toDir === key).map((s) => dirsOfPath(s.to).join('/')), job.keep);
    }
    S.journal = null;
    await idb('readwrite', (st) => st.delete('journal')).catch(() => null);
    say(errors.length ? errors.length + ' of ' + total + ' steps could not be undone: ' + errors.slice(0, 5).join(' · ') : 'Undone. ' + (back ? 'Files are back where they were.' : 'Nothing had been moved.'));
    S.plan = null;
    await rescan();
    S.busy = false;
    render();
  }

  /* ---------- name formats ---------- */
  function sampleResult() {
    const cat = S.cfgCat;
    const real = S.src && S.src.files.find((f) => Org.AUDIO.test(f.path) && f.tags && f.tags.album);
    const f = real || { path: 'Wild!/01 Piano Song.flac', lossless: true, tags: { artist: 'Erasure', album: 'Wild!', year: '1989', track: '1', title: 'Piano Song', label: 'Mute' } };
    const files = [{ path: f.path, lossless: f.lossless, tags: Object.assign({ label: 'Label' }, f.tags) }];
    const base = { files, name: 'x', type: 'mixed', config: store.config };
    const key = Org.plan(base).releases[0].key;
    const res = Org.plan(Object.assign(base, { categories: { [key]: cat } }));
    return res.rows[0].to;
  }
  function formatsHTML() {
    const cfg = store.config, c = cfg.categories[S.cfgCat];
    return '<div class="fc-org-grid">' +
      '<label>Lossless folder<input data-top="lossless" value="' + esc(cfg.lossless) + '"></label>' +
      '<label>Lossy folder<input data-top="lossy" value="' + esc(cfg.lossy) + '"></label>' +
      '<label>Other folder<input data-top="other" value="' + esc(cfg.other) + '"></label>' +
      '<label>Category<select id="fc-org-cat">' + Org.CATEGORIES.filter((x) => x.id !== 'unsorted').map((x) => '<option value="' + x.id + '"' + (x.id === S.cfgCat ? ' selected' : '') + '>' + esc(cfg.categories[x.id].folder) + '</option>').join('') + '</select></label>' +
      '<label>Folder name<input data-cat="folder" value="' + esc(c.folder) + '"></label>' +
      '<label>%suffix% text<input data-cat="suffix" value="' + esc(c.suffix) + '"></label></div>' +
      '<label class="fc-org-wide">Name format (folders and file name, / starts a folder)<input data-cat="mask" spellcheck="false" value="' + esc(c.mask) + '"></label>' +
      '<p class="fc-org-ex">Example: <span id="fc-org-ex">' + esc(sampleResult()) + '</span></p>' +
      '<p class="fc-org-help">Tags: %artist% %albumartist% %album% %year% %title% %track% %disc% %genre% %label%. Layout: %suffix% %category% %years% (range of a folder) %multidisc% (disc number when there is more than one disc). ' +
      'Functions: $num(%track%,2) $upper(x) $lower(x) $title(x) $left(x,n) $replace(x,find,with) $if(x,then,else) $if2(a,b).</p>' +
      '<div class="fc-org-row"><select id="fc-org-preset"><option value="">Saved presets…</option>' + store.presets.map((p, i) => '<option value="' + i + '">' + esc(p.name) + '</option>').join('') + '</select>' +
      '<button class="btn sm" type="button" data-org="preset-load">Use</button><button class="btn sm" type="button" data-org="preset-delete">Delete</button>' +
      '<input id="fc-org-preset-name" placeholder="Preset name"><button class="btn sm" type="button" data-org="preset-save">Save preset</button>' +
      '<button class="btn sm" type="button" data-org="export">Export</button><button class="btn sm" type="button" data-org="import">Import</button>' +
      '<button class="btn sm" type="button" data-org="reset">Reset to defaults</button></div>';
  }

  /* ---------- drawing ---------- */
  function say(text) { const m = el && el.querySelector('#fc-org-msg'); if (m) m.textContent = text; }
  const options = (list, value) => list.map(([v, t]) => '<option value="' + esc(v) + '"' + (v === value ? ' selected' : '') + '>' + esc(t) + '</option>').join('');

  function rolesHTML() {
    const dirs = new Set();
    for (const f of S.src.files) {
      const s = f.path.split('/'); s.pop();
      if (s.length) dirs.add(s[0]);
      if (s.length > 1) dirs.add(s[0] + '/' + s[1]);
    }
    if (!dirs.size) return '';
    const list = [...dirs].sort((a, b) => a.localeCompare(b));
    const names = [['', 'from the folder type'], ['artist', 'Artist'], ['label', 'Music label'], ['release', 'Album or release'], ['skip', 'Leave alone']];
    return '<details class="fc-org-roles"' + (Object.keys(S.roles).length ? ' open' : '') + '><summary>Folders inside (' + list.length + '): change what one means</summary>' +
      list.slice(0, 300).map((d) => '<label class="' + (d.indexOf('/') >= 0 ? 'sub' : '') + '"><span title="' + esc(d) + '">' + esc(d.split('/').pop()) + '</span><select data-role="' + esc(d) + '">' + options(names, S.roles[d] || '') + '</select></label>').join('') + '</details>';
  }
  function planHTML() {
    if (!S.plan) return '';
    const n = counts();
    const cats = Org.CATEGORIES.map((c) => [c.id, store.config.categories[c.id].folder]);
    const rows = S.plan.rows.filter((r) => !S.changesOnly || r.status !== 'ok');
    return '<section><h3>Preview</h3>' +
      (S.plan.releases.length ? '<details class="fc-org-rel" open><summary>' + S.plan.releases.length + ' releases: check the category of each</summary>' +
        S.plan.releases.slice(0, 300).map((r) => '<label><span>' + esc((r.artist || '?') + ' — ' + (r.album || r.dir || '?')) + ' <small>' + r.count + (r.lossless ? ' lossless' : ' lossy') + (r.note ? ' · ' + esc(r.note) : '') + '</small></span><select data-release="' + esc(r.key) + '">' + options(cats, r.category) + '</select></label>').join('') + '</details>' : '') +
      '<label class="fc-org-check"><input type="checkbox" id="fc-org-changes"' + (S.changesOnly ? ' checked' : '') + '> Show only what changes or needs a look</label>' +
      '<ol class="fc-org-list">' + rows.slice(0, SHOW_ROWS).map((r) => '<li class="' + r.status + '"><b>' + (r.status === 'move' ? 'move' : r.status === 'conflict' ? 'clash' : r.status) + '</b><div><span>' + esc(r.from) + '</span>' + (r.to !== r.from ? '<span class="to">→ ' + esc(r.to) + '</span>' : '') + (r.note ? '<small>' + esc(r.note) + '</small>' : '') + '</div></li>').join('') + '</ol>' +
      (rows.length > SHOW_ROWS ? '<p class="fc-org-help">Showing ' + SHOW_ROWS + ' of ' + rows.length + ' lines. Apply moves all of them.</p>' : '') +
      (S.src.handle ? '<button class="btn primary" type="button" data-org="apply"' + (n.move ? '' : ' disabled') + '>Apply: move ' + n.move + ' files</button>' : '<p class="fc-org-help">Preview only: this browser or this way of adding the folder gives no edit access. Use “Choose folder…” in Chrome or Edge to move files.</p>') +
      '</section>';
  }
  function render() {
    if (!el || el.hidden) return;
    const openFormats = !!el.querySelector('.fc-org-formats[open]');
    const types = Org.FOLDER_TYPES.map((t) => [t.id, t.label]);
    el.querySelector('#fc-org-body').innerHTML =
      '<section><h3>1. Folder to organize</h3>' +
      '<div class="fc-org-row"><button class="btn primary sm" type="button" data-org="pick">Choose folder…</button><span>' + (S.src ? '<strong>' + esc(S.src.name) + '</strong> · ' + S.src.files.length + ' files' : 'or drop a folder here') + '</span></div>' +
      (S.src ? '<label class="fc-org-wide">This folder is<select id="fc-org-type">' + options(types, S.type) + '</select></label>' + rolesHTML() : '') + '</section>' +
      '<section><h3>2. Where it goes</h3>' +
      '<label class="fc-org-check"><input type="radio" name="fc-org-dest" value="inside"' + (S.into ? '' : ' checked') + '> Rename inside the picked folder</label>' +
      '<label class="fc-org-check"><input type="radio" name="fc-org-dest" value="into"' + (S.into ? ' checked' : '') + (canPick() ? '' : ' disabled') + '> Sort into my music folder' + (S.root ? ': <strong>' + esc(S.root.name) + '</strong>' : '') + '</label>' +
      (canPick() ? '<div class="fc-org-row"><button class="btn sm" type="button" data-org="root">' + (S.root ? 'Change music folder…' : 'Choose music folder…') + '</button><button class="btn sm" type="button" data-org="skeleton">Create folder layout…</button><button class="btn sm" type="button" data-org="check">Check music folder</button></div>'
        : '<p class="fc-org-help">This browser cannot edit folders, so only a preview is possible. Chrome or Edge on a computer, opened from https or localhost, can move files.</p>') + '</section>' +
      '<details class="fc-org-formats"' + (openFormats ? ' open' : '') + '><summary>Name formats</summary>' + formatsHTML() + '</details>' +
      '<div class="fc-org-row"><button class="btn primary" type="button" data-org="preview"' + (S.src ? '' : ' disabled') + '>Preview</button><button class="btn sm" type="button" data-org="undo">Undo last run</button></div>' +
      planHTML();
  }

  /* ---------- events ---------- */
  function onClick(e) {
    const b = e.target.closest('[data-org]');
    if (!b || S.busy) return;
    const act = b.dataset.org;
    const preset = el.querySelector('#fc-org-preset');
    const chosen = preset && preset.value !== '' ? store.presets[Number(preset.value)] : null;
    if (act === 'close') close();
    else if (act === 'pick') pickSource();
    else if (act === 'root') pickRoot();
    else if (act === 'skeleton') createSkeleton();
    else if (act === 'check') checkRoot();
    else if (act === 'preview') preview();
    else if (act === 'apply') apply();
    else if (act === 'undo') undo();
    else if (act === 'reset') { if (window.confirm('Replace the name formats with the defaults? Saved presets are kept.')) { store.config = Org.defaultConfig(); changed(); } }
    else if (act === 'preset-load') { if (chosen) { store.config = Org.cleanConfig(chosen.config); changed(); } }
    else if (act === 'preset-delete') { if (chosen && window.confirm('Delete preset “' + chosen.name + '”?')) { store.presets.splice(Number(preset.value), 1); changed(); } }
    else if (act === 'preset-save') {
      const name = el.querySelector('#fc-org-preset-name').value.trim().slice(0, 60);
      if (!name) { say('Type a name for the preset.'); return; }
      store.presets = store.presets.filter((p) => p.name !== name).concat({ name, config: Org.cleanConfig(store.config) }).slice(-30);
      changed(); say('Preset “' + name + '” saved.');
    } else if (act === 'export') {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' }));
      a.download = 'filecraft-name-formats.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } else if (act === 'import') el.querySelector('#fc-org-import').click();
  }
  function changed() { saveStore(); S.plan = null; render(); }
  async function onChange(e) {
    const t = e.target;
    if (t.id === 'fc-org-input') {
      const files = [...t.files].map((file) => ({ file, path: file.webkitRelativePath.split('/').slice(1).join('/') || file.name }));
      const name = (t.files[0] && t.files[0].webkitRelativePath.split('/')[0]) || 'Folder';
      t.value = '';
      if (files.length) await setSource({ name, files });
    } else if (t.id === 'fc-org-import') {
      try {
        const v = JSON.parse(await t.files[0].text());
        store.config = Org.cleanConfig(v.config || v);
        for (const p of Array.isArray(v.presets) ? v.presets : []) if (p && p.name) store.presets = store.presets.filter((x) => x.name !== String(p.name)).concat({ name: String(p.name).slice(0, 60), config: Org.cleanConfig(p.config) }).slice(-30);
        changed(); say('Name formats imported.');
      } catch (err) { say('That file is not a name format file.'); }
      t.value = '';
    } else if (t.id === 'fc-org-type') { S.type = t.value; S.categories = {}; S.plan = null; if (S.type === 'root') S.into = false; render(); }
    else if (t.name === 'fc-org-dest') { S.into = t.value === 'into'; S.plan = null; render(); }
    else if (t.id === 'fc-org-cat') { S.cfgCat = t.value; render(); }
    else if (t.id === 'fc-org-changes') { S.changesOnly = t.checked; render(); }
    else if (t.dataset.role !== undefined) { if (t.value) S.roles[t.dataset.role] = t.value; else delete S.roles[t.dataset.role]; S.plan = null; render(); }
    else if (t.dataset.release !== undefined) { S.categories[t.dataset.release] = t.value; preview(); }
    else if (t.dataset.top || t.dataset.cat) {
      const next = JSON.parse(JSON.stringify(store.config));
      if (t.dataset.top) next[t.dataset.top] = t.value;
      else next.categories[S.cfgCat][t.dataset.cat] = t.value;
      store.config = Org.cleanConfig(next);
      saveStore();
      /* Update in place: redrawing here would swallow a click on the button that took the focus. */
      const c = store.config;
      t.value = t.dataset.top ? c[t.dataset.top] : c.categories[S.cfgCat][t.dataset.cat];
      el.querySelector('#fc-org-ex').textContent = sampleResult();
      if (S.plan) { S.plan = null; const sec = el.querySelector('.fc-org-list'); if (sec) sec.closest('section').remove(); say('The formats changed. Press Preview again.'); }
    }
  }
  function onInput(e) {
    if (e.target.dataset.cat !== 'mask' || !e.target.value.trim()) return;
    const before = store.config.categories[S.cfgCat].mask;
    store.config.categories[S.cfgCat].mask = e.target.value;
    el.querySelector('#fc-org-ex').textContent = sampleResult();
    store.config.categories[S.cfgCat].mask = before;
  }
  async function onDrop(e) {
    e.preventDefault(); e.stopPropagation();
    const it = e.dataTransfer && e.dataTransfer.items && e.dataTransfer.items[0];
    if (!it) return;
    const entry = it.webkitGetAsEntry && it.webkitGetAsEntry();
    let handle = null;
    try { handle = it.getAsFileSystemHandle ? await it.getAsFileSystemHandle() : null; } catch (err) { handle = null; }
    if (handle && handle.kind === 'directory') await setSource({ name: handle.name, handle });
    else if (entry && entry.isDirectory) await setSource({ name: entry.name, entry });
    else say('Drop a folder, not a file.');
  }
  function onKey(e) {
    if (e.key !== 'Escape') return;
    e.stopPropagation(); e.preventDefault();
    if (!S.busy) close();
  }

  function build() {
    el = document.createElement('div');
    el.className = 'fc-org';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Organize music');
    el.innerHTML = '<div class="fc-org-head"><h2>Organize music</h2><button class="btn sm" type="button" data-org="close">Close</button></div>' +
      '<p class="fc-org-msg" id="fc-org-msg" role="status" aria-live="polite"></p><div class="fc-org-body" id="fc-org-body"></div>' +
      '<input type="file" id="fc-org-input" webkitdirectory multiple hidden><input type="file" id="fc-org-import" accept=".json,application/json" hidden>';
    document.body.appendChild(el);
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    el.addEventListener('input', onInput);
    el.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); });
    el.addEventListener('dragenter', (e) => { e.preventDefault(); e.stopPropagation(); });
    el.addEventListener('drop', onDrop);
  }
  async function open(source) {
    if (!el) build();
    el.hidden = false;
    window.addEventListener('keydown', onKey, true);
    if (!S.root && canPick()) S.root = await kvGet('root');
    render();
    if (source) await setSource(source);
    else if (!S.src) say('Nothing is moved until you press Apply and confirm.');
  }
  function close() {
    el.hidden = true;
    window.removeEventListener('keydown', onKey, true);
  }

  /* The folder shown in the app's information pane, as a source. */
  async function fromApp(id, path) {
    const app = window.FileCraftCases && await window.FileCraftCases();
    const entry = app && app.entries.find((e) => String(e.id) === String(id));
    const node = entry && entry.node;
    if (!node) return null;
    const segs = String(path || '').split('/').filter(Boolean);
    const name = segs.length ? segs[segs.length - 1] : entry.name;
    if (node.handle) {
      let handle = node.handle;
      for (const s of segs) handle = await handle.getDirectoryHandle(s);
      return { name, handle };
    }
    const under = segs.length ? segs.join('/') + '/' : '';
    const files = (node.dropFiles || []).filter((f) => f.rel.startsWith(under)).map((f) => ({ file: f.file, path: f.rel.slice(under.length) }));
    if (files.length) return { name, files };
    let dir = node.entry;
    if (!dir || !dir.createReader) return null;
    for (const s of segs) dir = await new Promise((ok, no) => dir.getDirectory(s, {}, ok, no));
    return { name, entry: dir };
  }

  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('#fc-org-btn, [data-action="organize"]');
    if (!b) return;
    let source = null;
    if (b.dataset.action === 'organize') { try { source = await fromApp(b.dataset.id, b.dataset.path); } catch (err) { source = null; } }
    open(source);
  });

  window.FileCraftOrganizeUI = { open, close };
})();
