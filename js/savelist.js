/* FileCraft Save List: every source (a folder in the database) goes through stages, like a mail queue with segments:
   1 Files, 2 Explorer, 3 Identify, 4 Duplicates, 5 Formats, 6 Artwork, 7 Readable, 8 Text & ISBN.
   A stage shows ✔ only after a check passes (counts match), not just because it ran. The database layer
   (catalog-browser.js, /api/libraries/:id/savelist) does the checks; this file shows them, checks the Explorer,
   runs the next stage by itself when the one before is verified, and keeps a summary in the status line. */
(function () {
  'use strict';
  const B = () => window.FileCraftBrowser;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICON = { ok: '✔', run: '◐', bad: '⚠', wait: '○', ready: '▶', check: '…', later: '◌' };
  const TIP = { ok: 'Verified: the check passed', run: 'Running now', bad: 'The check found a problem', wait: 'Waits for the stage before it', ready: 'Ready: runs by itself, or press Run', check: 'Being checked', later: 'Not joined to the Save List yet' };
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
  async function load(libId) {
    const r = await call(libId);
    const sections = r.sections.map((s) => (s.id === 'explorer' && s.state === 'check' ? checkExplorer(r.library, s) : s));
    return { lib: r.library, sections };
  }
  /* Runs the next ready stage by itself, one at a time per source. */
  const auto = new Set();
  async function step(libId) {
    if (auto.has(libId)) return;
    auto.add(libId);
    try {
      for (let guard = 0; guard < 6; guard++) {
        const { sections } = await load(libId);
        const next = sections.find((s) => s.state === 'ready');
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
      const core = sections.filter((s) => s.state !== 'later');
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
        else { log('Save List: ' + b.dataset.run + ' started by hand'); call(libId, 'POST', { section: b.dataset.run }).then(() => step(libId)).catch((x) => log('Save List: ' + ((x && x.message) || x), 'error')); }
      } finally { setTimeout(paint, 400); }
    });
    document.body.append(d);
    if (window.FileCraftWindow) window.FileCraftWindow.dress(d);
    d.showModal();
    dlg = d;
    async function paint() {
      if (!d.isConnected) return;
      try {
        const { lib, sections } = await load(libId);
        const nm = d.querySelector('.fc-sl-name'); if (nm) nm.textContent = lib.name + ' · ' + Number(lib.fileCount || 0).toLocaleString('en-US') + ' files · ' + Number(lib.folderCount || 0).toLocaleString('en-US') + ' folders';
        d.querySelector('.fc-sl-body').innerHTML = '<table class="fc-sl-t">' + sections.map((s) => {
          const count = s.total ? Number(s.done || 0).toLocaleString('en-US') + ' / ' + Number(s.total).toLocaleString('en-US') : '';
          const btn = s.action ? '<button type="button" class="btn sm" data-run="' + esc(s.action) + '">' + (s.action === 'identify' ? 'Carry on' : s.action === 'explorer' ? 'Show' : 'Run') + '</button>' : '';
          return '<tr class="' + s.state + '"><td class="i ' + s.state + '" title="' + esc(TIP[s.state] || '') + '">' + (ICON[s.state] || '') + '</td><td><b>' + s.n + ' ' + esc(s.label) + '</b><br><small>' + esc(s.what) + '</small></td><td class="c">' + count + '</td><td><small>' + esc(s.note) + '</small></td><td>' + btn + '</td></tr>';
        }).join('') + '</table>';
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
