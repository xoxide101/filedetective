/* One Undo history for every rename, move and tag write that FileCraft makes on disk.
   Entries live in this browser (IndexedDB, with the folder handle), so undo works after a result screen is closed
   and after a reload. Undo never overwrites a file that has the old name now. */
(function (root) {
  'use strict';
  const DB_NAME = 'filecraft-history';
  const STORE = 'runs';
  const KEEP = 100;
  const ZIP_BACKUP_MAX = 64 * 1024 * 1024;
  const mem = new Map();
  let dbP = null, broken = false, busy = false, seq = 0;

  const Tw = () => root.FileCraftTagWrite;
  const Al = () => root.FileCraftAlbums;

  function openDb() {
    if (dbP) return dbP;
    dbP = new Promise((resolve) => {
      const fail = () => { broken = true; resolve(null); };
      try {
        if (!root.indexedDB) { fail(); return; }
        const rq = root.indexedDB.open(DB_NAME, 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore(STORE, { keyPath: 'id' });
        rq.onsuccess = () => resolve(rq.result);
        rq.onerror = rq.onblocked = fail;
      } catch (e) { fail(); }
    });
    return dbP;
  }
  async function tx(mode, fn) {
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const t = db.transaction(STORE, mode), rq = fn(t.objectStore(STORE));
        t.oncomplete = () => resolve({ value: rq ? rq.result : undefined });
        t.onerror = t.onabort = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  /* Writes the entry. When the browser cannot store it, it stays in memory until the page closes. */
  async function put(entry) {
    mem.set(entry.id, entry);
    const ok = await tx('readwrite', (s) => s.put(entry));
    if (!ok) broken = true;
    else mem.delete(entry.id);
    return Boolean(ok);
  }
  async function drop(id) {
    mem.delete(id);
    await tx('readwrite', (s) => s.delete(id));
  }
  /* All entries, newest first. */
  async function list() {
    const r = await tx('readonly', (s) => s.getAll());
    const map = new Map(((r && r.value) || []).map((e) => [e.id, e]));
    for (const [id, e] of mem) map.set(id, e);
    return Array.from(map.values()).sort((a, b) => (b.when - a.when) || (b.seq - a.seq));
  }
  async function get(id) { return (await list()).find((e) => e.id === id) || null; }

  async function prune() {
    const all = await list();
    if (all.length <= KEEP) return;
    const old = all.slice().reverse();
    const victims = old.filter((e) => e.undone).concat(old.filter((e) => !e.undone)).slice(0, all.length - KEEP);
    for (const e of victims) await drop(e.id);
  }

  /* Start an entry before the first change. Pass the planned items: if the page closes in the middle, Undo still
     knows them. add() records one more item; end(items) replaces the list with what really happened. */
  async function begin(meta, planned) {
    const when = Date.now();
    const entry = Object.assign({ id: when.toString(36) + '-' + (seq++) + '-' + Math.random().toString(36).slice(2, 7), when, seq, items: [] }, meta, { state: 'running', undone: 0 });
    if (planned) entry.items = planned.map((x) => Object.assign({}, x));
    let unsaved = 0, savedAt = when;
    if (planned) await put(entry);
    return {
      id: entry.id,
      entry,
      async add(item) {
        entry.items.push(item);
        if (++unsaved === 1 && entry.items.length === 1) { unsaved = 0; await put(entry); return; }
        if (unsaved >= 20 || Date.now() - savedAt > 800) { unsaved = 0; savedAt = Date.now(); await put(entry); }
      },
      save: () => put(entry),
      async end(items) {
        if (items) entry.items = items.map((x) => Object.assign({}, x));
        entry.state = 'done';
        if (!stepCount(entry)) { await drop(entry.id); return { id: '', saved: true }; }
        const saved = await put(entry);
        await prune();
        return { id: entry.id, saved };
      },
    };
  }
  async function record(meta, items) {
    const run = await begin(meta);
    for (const x of items) run.entry.items.push(Object.assign({}, x));
    return run.end();
  }

  function stepCount(e) {
    if (e.kind === 'organize') return (e.phases || []).reduce((n, p) => n + p.filter((s) => !s.undone).length, 0);
    return (e.items || []).filter((x) => !x.undone).length;
  }

  const baseOf = (p) => String(p).slice(String(p).lastIndexOf('/') + 1);
  const parentOf = (p) => { const s = String(p); return s.indexOf('/') >= 0 ? s.slice(0, s.lastIndexOf('/')) : ''; };
  async function walk(dir, rel) {
    let d = dir;
    for (const seg of String(rel || '').split('/').filter(Boolean)) d = await d.getDirectoryHandle(seg);
    return d;
  }
  const msgOf = (e) => (e && e.message) || String(e);

  function handlesOf(e) { return [e.dirHandle, e.src, e.dst].filter(Boolean); }
  /* Ask for edit access. Call this first in a click handler, before other work. */
  async function allow(entry) {
    for (const h of handlesOf(entry)) {
      if (typeof h.queryPermission !== 'function') continue;
      let p = 'denied';
      try {
        p = await h.queryPermission({ mode: 'readwrite' });
        if (p !== 'granted' && typeof h.requestPermission === 'function') p = await h.requestPermission({ mode: 'readwrite' });
      } catch (e) { p = 'denied'; }
      if (p !== 'granted') return false;
    }
    return true;
  }

  /* Put the old entry names back inside a ZIP archive (used when no copy of the old archive was kept). */
  async function renameZipEntries(bytes, entries) {
    const Zip = root.FileCraftZip;
    const map = new Map(entries.map((x) => [x.newName, x.oldName]));
    const z = Zip.read(bytes);
    const inner = [];
    for (const e of z.entries) {
      const nm = map.has(e.name) ? map.get(e.name) : e.name;
      if (e.dir) inner.push({ name: /\/$/.test(nm) ? nm : nm + '/', data: new Uint8Array(0) });
      else inner.push({ name: nm, data: await Zip.extract(bytes, e, Zip.MAX_ENTRY || 200 * 1024 * 1024) });
    }
    return Zip.make(inner, { deflate: true });
  }
  async function writeFile(fh, data) {
    const w = await fh.createWritable();
    await w.write(data);
    await w.close();
  }

  async function undoCleanItem(dir, x) {
    if (x.t === 'folder') {
      const parent = await walk(dir, parentOf(x.newRel));
      const res = await Al().renameEntriesInDir(parent, [{ oldName: baseOf(x.newRel), newName: baseOf(x.oldRel), kind: 'folder' }]);
      if (!res.done.length) throw new Error(res.errors[0] || 'The folder was not renamed back.');
      return;
    }
    if (x.zip) {
      const parent = await walk(dir, parentOf(x.newRel));
      const fh = await parent.getFileHandle(baseOf(x.newRel));
      const file = await fh.getFile();
      if (x.afterSize != null && file.size !== x.afterSize) throw new Error('the archive was changed after the clean, so it is left as it is.');
      if (x.oldRel.toLowerCase() !== x.newRel.toLowerCase()) {
        let taken = true;
        try { await parent.getFileHandle(baseOf(x.oldRel)); } catch (e) { taken = false; }
        if (taken) throw new Error('a file named "' + baseOf(x.oldRel) + '" is already in that folder.');
      }
      const data = x.backup ? x.backup : await renameZipEntries(new Uint8Array(await file.arrayBuffer()), x.zip);
      await writeFile(fh, data);
    }
    if (x.oldRel !== x.newRel) await Tw().moveFileInDir(dir, x.newRel, x.oldRel);
  }

  async function undoTagItem(dir, x) {
    const T = Tw();
    const fh = await dir.getFileHandle(x.name, { create: false });
    const f = await fh.getFile();
    let bytes = new Uint8Array(await f.arrayBuffer());
    const r1 = T.editTags(bytes, x.oldTags || {});
    if (!r1.ok) throw new Error(r1.error || 'The tags cannot be written.');
    bytes = r1.bytes;
    if (x.coverChanged) { const r2 = T.setCover(bytes, x.oldCover || null); if (!r2.ok) throw new Error(r2.error || 'The cover cannot be written.'); bytes = r2.bytes; }
    await writeFile(fh, bytes);
  }

  const REVERSE = {
    move: (e, x) => Tw().moveFileInDir(e.dirHandle, x.newName, x.oldName),
    save: (e, x) => undoTagItem(e.dirHandle, x),
    clean: (e, x) => undoCleanItem(e.dirHandle, x),
    dbfile: async (e, x) => {
      const cat = root.FileCraftBrowser;
      if (!cat) throw new Error('The database tools are not loaded.');
      await cat.renameFolderFile(e.libId, x.oldName, e.db, true);
    },
  };
  const nameOf = (x) => x.name || x.newName || x.newRel || '';

  async function undoItemsOf(e, done, errors) {
    const left = e.items.filter((x) => !x.undone).reverse();
    if (e.kind === 'names') {
      const res = await Al().renameEntriesInDir(e.dirHandle, left.map((x) => ({ oldName: x.newName, newName: x.oldName, kind: x.kind })));
      for (const d of res.done) {
        const hit = left.find((x) => x.newName === d.oldName && x.oldName === d.newName);
        if (hit) hit.undone = 1;
        done.push({ oldName: d.oldName, newName: d.newName, kind: d.kind });
      }
      errors.push(...res.errors);
      if (e.levels && res.done.length && root.localStorage) {
        try {
          const all = JSON.parse(root.localStorage.getItem(e.levels.key)) || {};
          root.localStorage.setItem(e.levels.key, JSON.stringify(Al().renameLevels(all, e.levels.base || '', res.done)));
        } catch (err) { /* saved folder levels are a convenience */ }
      }
      return;
    }
    const back = REVERSE[e.kind];
    if (!back) throw new Error('This kind of change cannot be undone by this version.');
    for (const x of left) {
      try {
        await back(e, x);
        x.undone = 1;
        done.push(e.kind === 'save' ? { name: x.name } : { oldName: x.newName || x.newRel, newName: x.oldName || x.oldRel, kind: x.kind || x.t });
      } catch (err) { errors.push(nameOf(x) + ': ' + msgOf(err)); }
    }
  }

  async function undoOrganize(e, done, errors) {
    const T = Tw();
    const dirsOf = (p) => String(p).split('/').slice(0, -1).join('/');
    for (const phase of e.phases.slice().reverse()) {
      const back = [];
      for (const s of phase.slice().reverse()) {
        if (s.undone) continue;
        try {
          await T.moveFileBetween(e[s.toDir], s.to, e[s.fromDir], s.from);
          s.undone = 1; back.push(s); done.push({ oldName: s.to, newName: s.from });
        } catch (err) { errors.push(s.from + ': ' + msgOf(err)); }
      }
      for (const key of ['src', 'dst']) await T.removeEmptyDirs(e[key], back.filter((s) => s.toDir === key).map((s) => dirsOf(s.to)), e.keep);
    }
  }

  /* Reverse one entry. Steps that fail stay in the entry, so Undo can be tried again. */
  async function undo(id) {
    const done = [], errors = [];
    const fail = (m) => ({ ok: false, done, errors: [m], left: 0 });
    if (busy) return fail('Another undo is still running.');
    busy = true;
    try {
      const e = await get(id);
      if (!e) return fail('This change is not in the Undo history any more.');
      if (e.undone) return fail('This change was already undone.');
      if (!(await allow(e))) return fail('FileCraft does not have edit access to this folder. Allow edit access, then try again.');
      try {
        if (e.kind === 'organize') await undoOrganize(e, done, errors);
        else await undoItemsOf(e, done, errors);
      } catch (err) { errors.push(msgOf(err)); }
      const left = stepCount(e);
      if (!left) e.undone = Date.now();
      e.state = 'done';
      await put(e);
      if (e.kind === 'clean' && done.length && root.FileCraftBrowser && root.FileCraftBrowser.restoreNames) {
        try { await root.FileCraftBrowser.restoreNames(e.db, e.libId, done); }
        catch (err) { errors.push('The files are back, but the source list was not updated. Press Rescan.'); }
      }
      if (done.length && root.dispatchEvent && root.CustomEvent) root.dispatchEvent(new root.CustomEvent('fc-undone', { detail: { id: e.id, kind: e.kind, source: e.source || '', libId: e.libId, db: e.db } }));
      return { ok: done.length > 0, done, errors, left };
    } finally { busy = false; }
  }

  /* The line a confirm screen shows, so nobody expects an undo that the browser cannot keep. */
  function note() {
    return broken
      ? 'This browser cannot keep an undo record (storage is blocked or full), so you can undo this only until you reload or close this page.'
      : 'You can undo this later in Undo history (top bar), also after a reload.';
  }

  /* ---------- logs from earlier versions ---------- */
  function takeOld(name, store, key) {
    return new Promise((resolve) => {
      try {
        const rq = root.indexedDB.open(name, 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore(store);
        rq.onerror = rq.onblocked = () => resolve(null);
        rq.onsuccess = () => {
          const db = rq.result;
          try {
            const t = db.transaction(store, 'readwrite'), s = t.objectStore(store), g = s.get(key);
            g.onsuccess = () => { if (g.result) s.delete(key); };
            t.oncomplete = () => { db.close(); resolve(g.result || null); };
            t.onerror = t.onabort = () => { db.close(); resolve(null); };
          } catch (e) { db.close(); resolve(null); }
        };
      } catch (e) { resolve(null); }
    });
  }
  async function importOld() {
    if (!root.indexedDB || !(await openDb())) return;
    const tags = await takeOld('filecraft-undo', 'undo', 'log');
    for (const op of Array.isArray(tags) ? tags : []) {
      await put({ id: 'old-' + op.time + '-' + (seq++), seq, when: op.time || Date.now(), kind: op.kind, source: 'tag', label: op.label || 'Tag editor', dirName: op.dirName, dirHandle: op.dirHandle, items: op.items || [], state: 'done', undone: 0 });
    }
    const job = await takeOld('filecraft-organize', 'kv', 'journal');
    if (job && job.phases) await put({ id: 'old-org-' + job.when, seq: seq++, when: job.when, kind: 'organize', label: 'Organize music', dirName: job.src && job.src.name, src: job.src, dst: job.dst, phases: job.phases, keep: job.keep || [], items: [], state: 'done', undone: 0 });
  }

  const ready = importOld().catch(() => {});

  /* ---------- the Undo history window ---------- */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let box = null, shown = [], asking = '', message = '';

  function lines(e) {
    const all = e.kind === 'organize' ? [].concat(...e.phases).map((s) => ({ a: s.from, b: s.to, u: s.undone }))
      : e.items.map((x) => e.kind === 'save' ? { a: x.name, b: 'tags written' + (x.coverChanged ? ' and cover' : ''), u: x.undone }
        : { a: x.oldName || x.oldRel, b: (x.newName || x.newRel) + (x.zip ? ' (+ ' + x.zip.length + ' names inside the ZIP)' : ''), u: x.undone });
    let out = '<ul>';
    for (const l of all.slice(0, 100)) out += '<li' + (l.u ? ' class="fc-undo-back"' : '') + '>' + esc(l.a) + ' → ' + esc(l.b) + (l.u ? ' · put back' : '') + '</li>';
    if (all.length > 100) out += '<li>…and ' + (all.length - 100) + ' more</li>';
    return out + '</ul>';
  }
  function caution(e) {
    const out = [];
    if (shown.some((o) => o !== e && !o.undone && o.when > e.when && o.dirName === e.dirName)) out.push('A newer change in this folder is not undone yet. Undo the newer one first, or some steps can fail.');
    if (e.kind === 'save') out.push('The old tags are written back. The file is not byte-for-byte the old one: track and disc numbers can come back as two digits (1 as 01). Changes made to these files after that save are lost.');
    if (e.kind === 'clean' && e.items.some((x) => x.zip && !x.backup)) out.push('Large ZIP archives are packed again with the old names: the names come back, but the archive is not byte-for-byte the old one.');
    out.push('Nothing is overwritten. Empty folders can stay.');
    return out.join(' ');
  }
  function renderBox() {
    let html = '';
    if (broken) html += '<p class="fc-undo-warn">This browser cannot keep the history (storage is blocked or full). Entries are lost when you reload or close this page.</p>';
    if (message) html += '<p class="fc-undo-msg" role="status">' + esc(message) + '</p>';
    if (!shown.length) html += '<p>No changes yet. Renames, moves and tag saves that FileCraft makes on disk are listed here.</p>';
    for (const e of shown) {
      const n = stepCount(e);
      html += '<section class="fc-undo-run' + (e.undone ? ' fc-undone' : '') + '"><div class="fc-undo-head"><div><strong>' + esc(e.label) + '</strong> · folder "' + esc(e.dirName || '?') + '"<br><span>' + esc(new Date(e.when).toLocaleString()) + ' · ' + (e.undone ? 'undone ' + esc(new Date(e.undone).toLocaleString()) : n + ' change' + (n === 1 ? '' : 's') + (e.state === 'running' ? ' · not finished' : '')) + '</span></div>';
      if (!e.undone && asking !== e.id) html += '<button class="btn sm" type="button" data-undo="' + esc(e.id) + '">Undo…</button>';
      html += '</div>';
      if (asking === e.id) html += '<p class="fc-undo-warn">' + esc(caution(e)) + '</p><div class="fc-undo-acts"><button class="btn sm" type="button" data-cancel="1">Cancel</button><button class="btn sm primary" type="button" data-yes="' + esc(e.id) + '">Yes, undo ' + n + ' change' + (n === 1 ? '' : 's') + '</button></div>';
      html += '<details><summary>Show changes</summary>' + lines(e) + '</details></section>';
    }
    box.querySelector('.fc-undo-body').innerHTML = html;
  }
  async function refresh() { shown = await list(); if (box) renderBox(); }
  async function open() {
    const doc = root.document;
    if (!box) {
      box = doc.createElement('div');
      box.className = 'fc-undo-modal';
      box.innerHTML = '<div class="fc-undo-card" role="dialog" aria-modal="true" aria-label="Undo history"><header><h2>Undo history</h2><button class="btn sm" type="button" data-close="1">Close</button></header><div class="fc-undo-body"></div></div>';
      box.addEventListener('click', async (ev) => {
        const t = ev.target.closest('button');
        if (ev.target === box || (t && t.dataset.close)) { box.hidden = true; return; }
        if (!t) return;
        if (t.dataset.undo) { asking = t.dataset.undo; message = ''; renderBox(); }
        else if (t.dataset.cancel) { asking = ''; renderBox(); }
        else if (t.dataset.yes) {
          const id = t.dataset.yes, e = shown.find((x) => x.id === id);
          t.disabled = true; t.textContent = 'Undoing…';
          /* Permission prompts need the click, so ask before anything else. */
          if (e) await allow(e);
          const r = await undo(id);
          asking = '';
          message = (r.done.length ? 'Undid ' + r.done.length + ' change' + (r.done.length === 1 ? '' : 's') + '.' : 'Nothing was undone.') + (r.errors.length ? ' ' + r.errors.length + ' not undone: ' + r.errors.slice(0, 5).join('; ') : '');
          await refresh();
        }
      });
      box.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); box.hidden = true; } });
      doc.body.appendChild(box);
    }
    asking = ''; message = '';
    box.hidden = false;
    await ready;
    await refresh();
    const close = box.querySelector('[data-close]');
    if (close) close.focus();
  }

  const api = { ready, begin, record, list, get, undo, allow, note, open, drop, count: stepCount, ZIP_BACKUP_MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftUndo = api;
  if (root.document) {
    const wire = () => { const b = root.document.getElementById('fc-undo-btn'); if (b) b.addEventListener('click', () => { open(); }); };
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', wire); else wire();
  }
})(typeof window !== 'undefined' ? window : globalThis);
