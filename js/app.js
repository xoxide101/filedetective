/* FileCraft — the file detective. Inspects any file in the browser:
   what it is (from its bytes), its facts and hashes, a preview, a hex view and conversions. */
(function () {
  'use strict';

  const Identify = window.FileCraftIdentify;
  const Hash = window.FileCraftHash;
  const Zip = window.FileCraftZip;
  const Tables = window.FileCraftTables;
  const Doc = window.CraftWorksImport;
  const Names = window.FileCraftNames || null;
  const Counts = window.FileCraftCounts || null;
  const Covers = window.FileCraftCovers || null;
  const BUILD = 159;
  /* Files larger than this are not loaded into memory as a whole: FileCraft reads only
     the first part, and plays or saves large media from the File or the server stream. */
  const BIG_FILE_BYTES = 256 * 1024 * 1024;
  const BIG_SAMPLE_BYTES = 1024 * 1024;
  const EMPTY_BYTES = new Uint8Array(0);
  const FOLDER_DEPTH_LIMIT = 20;
  const TREE_TYPES = [
    ['folder', 'Folders'], ['pdf', 'PDF'], ['image', 'Images'], ['document', 'Documents'], ['sheet', 'Spreadsheets'], ['slides', 'Presentations'],
    ['ebook', 'Ebooks'], ['comic', 'Comics'], ['archive', 'Archives'], ['text', 'Text'], ['code', 'Code'], ['audio', 'Audio'],
    ['video', 'Video'], ['font', 'Fonts'], ['mail', 'Messages'], ['data', 'Data'], ['other', 'Other'],
  ];

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TE = new TextEncoder();
  const enc = (s) => TE.encode(s);
  const fmtDate = (ms) => { try { return new Date(ms).toLocaleString(); } catch (e) { return String(ms); } };
  function baseName(name) {
    const s = String(name || '').replace(/^.*[\\/]/, '');
    if (/^\.[^.]+$/.test(s)) return 'file';
    return s.replace(/\.[^./\\]+$/, '') || 'file';
  }
  function folderOf(rel) { const r = String(rel || ''); const i = r.lastIndexOf('/'); return i >= 0 ? r.slice(0, i) : ''; }
  function baseFileName(name) { return String(name || '').replace(/^.*[\\/]/, ''); }
  /* ---------- full path and English (converted) name shown in the report ---------- */
  const BASE_PATH_KEY = 'fc-base-path';
  function baseFolderPath() { try { return String(localStorage.getItem(BASE_PATH_KEY) || '').trim(); } catch (e) { return ''; } }
  function joinFullPath(base, rel) {
    const b = String(base || '').replace(/[\\/]+$/, '');
    const r = String(rel || '').replace(/^[\\/]+/, '');
    if (!b) return r;
    const win = /^[A-Za-z]:[\\/]/.test(b) || b.indexOf('\\') >= 0;
    return b + (win ? '\\' : '/') + (win ? r.replace(/\//g, '\\') : r.replace(/\\/g, '/'));
  }
  function folderOfPath(full) { const s = String(full || ''); const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')); return i > 0 ? s.slice(0, i) : ''; }
  /* Full path of a case file: the library path when known, else the folder path set in this browser plus the file name. */
  function fullPathOf(entry) {
    if (!entry) return '';
    const name = String(entry.name || '');
    if (entry.fullPath) return entry.fullPath;
    const base = baseFolderPath();
    if (!base) return name;
    const segs = name.replace(/\\/g, '/').split('/').filter(Boolean);
    const bsegs = base.replace(/\\/g, '/').split('/').filter(Boolean);
    if (segs.length > 1 && bsegs.length && segs[0].toLowerCase() === bsegs[bsegs.length - 1].toLowerCase()) return joinFullPath(base, segs.slice(1).join('/'));
    return joinFullPath(base, name);
  }
  const ENC_NAMES = { 'utf-8': 'UTF-8', 'windows-1252': 'Windows-1252', 'utf-16le': 'UTF-16 LE', 'utf-16be': 'UTF-16 BE', iso88591: 'ISO-8859-1' };
  const encName = (e) => ENC_NAMES[e] || e;

  /* ---------- Case files panel width (drag the handle beside it, double-click resets) ---------- */
  const SIDE_W_KEY = 'fc-side-w-v1';
  const SIDE_W_DEFAULT = 290, SIDE_W_MIN = 200, SIDE_W_MAX = 900;
  function sideWidthMax() { const vw = window.innerWidth || 1280; return Math.max(SIDE_W_MIN, Math.min(SIDE_W_MAX, Math.round(vw - 340))); }
  function sideWidthClamp(w) { const n = Math.round(Number(w) || 0) || SIDE_W_DEFAULT; return Math.max(SIDE_W_MIN, Math.min(sideWidthMax(), n)); }
  function applySideWidth(w, save) {
    const app = $('fc-app'); if (!app) return 0;
    const px = sideWidthClamp(w);
    app.style.setProperty('--side-w', px + 'px');
    const h = $('fc-side-resizer');
    if (h) {
      h.setAttribute('aria-valuenow', String(px)); h.setAttribute('aria-valuemin', String(SIDE_W_MIN)); h.setAttribute('aria-valuemax', String(sideWidthMax()));
      h.title = 'Drag to resize the Case files panel (' + px + ' px). Double-click to reset. Arrow keys also resize.';
    }
    if (save) { try { localStorage.setItem(SIDE_W_KEY, String(px)); } catch (e) { /* ignore */ } }
    return px;
  }
  function initSideResize() {
    const app = $('fc-app'), handle = $('fc-side-resizer');
    if (!app || !handle) return;
    let saved = 0;
    try { saved = Number(localStorage.getItem(SIDE_W_KEY)) || 0; } catch (e) { saved = 0; }
    applySideWidth(saved || SIDE_W_DEFAULT, false);
    let drag = null;
    const onMove = (e) => {
      if (!drag) return;
      const left = app.getBoundingClientRect().left;
      const pad = parseFloat(getComputedStyle(app).paddingLeft) || 0;
      applySideWidth(e.clientX - left - pad, false);
    };
    const onUp = () => {
      if (!drag) return;
      drag = null; handle.classList.remove('on'); document.body.classList.remove('fc-resizing');
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
      const cur = parseFloat(app.style.getPropertyValue('--side-w')) || SIDE_W_DEFAULT;
      applySideWidth(cur, true);
    };
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      drag = e.pointerId;
      try { handle.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      handle.classList.add('on'); document.body.classList.add('fc-resizing');
      window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
      e.preventDefault();
    });
    handle.addEventListener('dblclick', () => { applySideWidth(SIDE_W_DEFAULT, true); });
    handle.addEventListener('keydown', (e) => {
      const cur = parseFloat(app.style.getPropertyValue('--side-w')) || SIDE_W_DEFAULT;
      let next = null;
      if (e.key === 'ArrowLeft') next = cur - (e.shiftKey ? 40 : 12);
      else if (e.key === 'ArrowRight') next = cur + (e.shiftKey ? 40 : 12);
      else if (e.key === 'Home') next = SIDE_W_DEFAULT;
      if (next === null) return;
      e.preventDefault();
      applySideWidth(next, true);
    });
    window.addEventListener('resize', () => {
      const cur = parseFloat(app.style.getPropertyValue('--side-w')) || SIDE_W_DEFAULT;
      applySideWidth(cur, false);
    });
  }

  /* ---------- state ---------- */
  /* Library mode follows what is loaded here. */
  let casesRestored;
  const restored = new Promise((resolve) => { casesRestored = resolve; });
  /* Only your own case files: File library folders shown in the Explorer are links to the same files the Library already follows. */
  window.FileCraftCases = async () => { await restored; return { entries: state.entries.filter((e) => !e.linkKey), load: loadFolderNode }; };

  const state = {
    entries: [],
    active: null,
    home: false,
    explorerOpen: false,
    tab: 'overview',
    seq: 0,
    renderToken: 0,
    pmode: {},
    pzoom: {},
    enc: {},
    hexOff: {},
    docs: new Map(),
    pdf: new Map(),
    lastConv: {},
    urls: [],
    busy: false,
    treeQ: '', treeType: '', treeKinds: new Set(), treeLangs: new Set(), treeReads: new Set(), treeSort: '', expanded: new Set(), treeBusy: false, treeToken: 0,
    lib: null, dbAdding: null, dbs: [], homeDbBusy: false,
    sel: new Set(), selAnchor: '', flatKeys: [], ctx: null, pendingFocus: '', pendingSelFocus: '', archiving: false, enName: {},
    dialog: null, tempWarned: false,
    albums: {}, albumFolder: null,
    types: { q: '', state: 'all', group: 'all' },
  };

  function activeEntry() { return state.entries.find((e) => e.id === state.active) || null; }
  function defaultTabFor(entry) {
    if (!entry || entry.type === 'folder') return 'overview';
    return viewerKind(entry) === 'none' ? 'overview' : 'preview';
  }
  function trackUrl(url) { state.urls.push(url); return url; }

  /* ---------- toast ---------- */
  let toastTimer = 0;
  /* Debug log: the last 500 things FileCraft did (scan stages, saves, messages, errors), with times; Copy puts it on
     the clipboard to send. Kept in this tab only. */
  const debugLines = [];
  let debugLog = function (kind, text) {
    const t = new Date();
    debugLines.push(t.toTimeString().slice(0, 8) + '.' + String(t.getMilliseconds()).padStart(3, '0') + '  ' + kind.padEnd(6) + ' ' + String(text).slice(0, 400));
    if (debugLines.length > 500) debugLines.shift();
  };
  window.FileCraftDebug = { log: debugLog, lines: () => debugLines.slice() };
  debugLog('start', 'FileCraft Build ' + (typeof BUILD !== 'undefined' ? BUILD : '?') + ' · ' + location.protocol + ' · ' + navigator.userAgent.replace(/^.*(Chrome\/[\d.]+).*$/, '$1'));
  window.addEventListener('error', (e) => debugLog('error', (e.message || 'error') + (e.filename ? ' @ ' + e.filename.split('/').pop() + ':' + e.lineno : '')));
  window.addEventListener('unhandledrejection', (e) => debugLog('error', 'Unhandled: ' + ((e.reason && e.reason.message) || e.reason)));
  let lastScanLine = '';
  window.addEventListener('fc-scan-progress', (e) => {
    const d = e.detail || {};
    const line = (d.phase || '?') + (d.deep ? ' (deep)' : '') + ' ' + (d.done || 0) + (d.total ? '/' + d.total : '') + (d.folders ? ' · ' + d.folders + ' folders' : '') + (d.problems ? ' · ' + d.problems + ' problems' : '');
    const step = (d.phase || '') + (d.deep ? 'd' : '') + Math.floor((d.done || 0) / 100);
    if (step !== lastScanLine || d.phase === 'done' || d.phase === 'listed') { lastScanLine = step; debugLog('scan', line + (d.current ? ' · ' + d.current : '')); }
    if (d.phase === 'done' && d.errors && d.errors.length) for (const x of d.errors.slice(0, 10)) debugLog('problem', x);
  });
  function showDebug() {
    const d = document.createElement('dialog');
    d.className = 'fc-dialog';
    d.innerHTML = '<h3>Debug log</h3><p class="fc-hint">What FileCraft did in this tab, newest last. Copy it and send it to me if something looks wrong.</p><pre style="max-height:60vh;overflow:auto;font-size:11.5px;white-space:pre-wrap;background:rgba(0,0,0,.04);padding:8px;border-radius:6px"></pre><div class="fc-dialog-foot"><button type="button" class="btn sm" data-copy>Copy</button> <button type="button" class="btn sm" data-close>Close</button></div>';
    d.querySelector('pre').textContent = debugLines.join('\n') || '(empty)';
    d.querySelector('[data-copy]').addEventListener('click', async () => { try { await navigator.clipboard.writeText(debugLines.join('\n')); toast('Debug log copied.'); } catch (e) { toast('Could not copy: select the text and press Ctrl+C.'); } });
    d.querySelector('[data-close]').addEventListener('click', () => d.close());
    d.addEventListener('close', () => d.remove());
    document.body.append(d);
    if (window.FileCraftWindow) window.FileCraftWindow.dress(d);
    d.showModal();
    const pre = d.querySelector('pre'); pre.scrollTop = pre.scrollHeight;
  }
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#fc-debug-btn, #fc-debug-fab')) showDebug(); });
  /* The status line: a permanent bar along the bottom of every page (Explorer and Library). Left: 🐞 opens the Debug
     log (red count = errors since the page loaded). Then what is running now (scan stage and count, pulsing dot),
     the last message, whether the page is secure, and the build. */
  let debugErrors = 0;
  const bar = document.createElement('div');
  bar.id = 'fc-statusline'; bar.setAttribute('role', 'status');
  bar.innerHTML = '<button type="button" id="fc-debug-fab" title="Debug log: what FileCraft did (scans, saves, errors). Click to view, copy and send." aria-label="Debug log">🐞<b hidden></b></button>'
    + '<span class="fc-sl-run" title="What is running now"><i hidden></i><span>Idle</span></span>'
    + '<span class="fc-sl-msg" title="The last message"></span>'
    + '<span class="fc-sl-sec"></span><span class="fc-sl-build"></span>';
  const css = document.createElement('style');
  css.textContent = '#fc-statusline{position:fixed;left:0;right:0;bottom:0;height:24px;z-index:2147483000;display:flex;align-items:center;gap:10px;padding:0 8px;background:#f3ead9;border-top:1px solid rgba(0,0,0,.18);font:12px/24px system-ui,sans-serif;color:#3b2f20;white-space:nowrap;overflow:hidden}'
    + '#fc-statusline button{position:relative;border:0;background:none;font-size:15px;line-height:22px;cursor:pointer;padding:0 4px;border-radius:4px}#fc-statusline button:hover{background:rgba(0,0,0,.08)}'
    + '#fc-statusline button b{position:absolute;right:-6px;top:-1px;min-width:14px;height:14px;border-radius:7px;background:#c0392b;color:#fff;font:700 9px/14px system-ui;padding:0 3px}'
    + '.fc-sl-run{display:flex;align-items:center;gap:5px;font-weight:600;font-variant-numeric:tabular-nums}.fc-sl-run i{width:8px;height:8px;border-radius:50%;background:#e67e22;animation:fcDbgPulse 1s infinite}'
    + '.fc-sl-msg{flex:1;overflow:hidden;text-overflow:ellipsis;color:#6b5a44}.fc-sl-sec,.fc-sl-build{color:#6b5a44}'
    + '@keyframes fcDbgPulse{0%,100%{opacity:1}50%{opacity:.25}}'
    + 'body{padding-bottom:24px}.lib{bottom:24px!important}.fcw-dock{bottom:32px!important}.lib-player{bottom:36px!important}';
  document.head.append(css);
  const slCount = bar.querySelector('#fc-debug-fab b'), slDot = bar.querySelector('.fc-sl-run i'), slRun = bar.querySelector('.fc-sl-run span'), slMsg = bar.querySelector('.fc-sl-msg');
  const secure = window.isSecureContext;
  bar.querySelector('.fc-sl-sec').textContent = secure ? '🔒 secure' : '⚠ not secure';
  bar.querySelector('.fc-sl-sec').title = secure ? 'Secure page: folders stay connected after a reload and fingerprints are fast.' : 'Plain http page: folders do not stay connected after a reload. Use the https :8081 address.';
  bar.querySelector('.fc-sl-build').textContent = 'Build ' + BUILD;
  const addBar = () => { if (!document.getElementById('fc-statusline')) document.body.append(bar); };
  if (document.body) addBar(); else document.addEventListener('DOMContentLoaded', addBar);
  const origLog = debugLog;
  window.FileCraftDebug.log = debugLog = function (kind, text) {
    origLog(kind, text);
    if (kind === 'error' || kind === 'problem') { debugErrors++; slCount.hidden = false; slCount.textContent = debugErrors > 99 ? '99+' : String(debugErrors); }
    if (kind === 'note' || kind === 'error') { slMsg.textContent = String(text); slMsg.title = String(text); }
  };
  /* Another FileCraft tab on the same browser shares the same database: two scans at once can overwrite each
     other's saves. Tabs say hello on a channel; if another answers, the status line warns (and the Debug log notes it). */
  try {
    const me = Math.random().toString(36).slice(2), others = new Map();
    const ch = new BroadcastChannel('filecraft-tabs');
    const warn = bar.querySelector('.fc-sl-msg');
    const show = () => {
      for (const [k, t] of others) if (Date.now() - t > 7000) others.delete(k);
      let el = document.getElementById('fc-sl-tabs');
      if (!others.size) { if (el) el.remove(); return; }
      if (!el) { el = document.createElement('span'); el.id = 'fc-sl-tabs'; el.style.cssText = 'color:#fff;background:#b03a2e;border-radius:4px;padding:0 6px;font-weight:700'; bar.insertBefore(el, warn); debugLog('note', 'FileCraft is open in another tab too'); }
      el.textContent = '⚠ open in ' + (others.size + 1) + ' tabs';
      el.title = 'FileCraft is open in ' + (others.size + 1) + ' tabs of this browser. They share one database: scanning in two tabs at once can overwrite each other. Keep one tab.';
    };
    ch.onmessage = (e) => { if (e.data && e.data.id && e.data.id !== me) { others.set(e.data.id, Date.now()); if (e.data.hello) ch.postMessage({ id: me }); show(); } };
    /* never close the channel: a hidden page (back/forward cache, tab switch) can come back and post again */
    const post = (m) => { try { ch.postMessage(m); } catch (e) { /* page is going away */ } };
    post({ id: me, hello: true });
    setInterval(() => { post({ id: me }); show(); }, 3000);
    window.addEventListener('pageshow', (e) => { if (e.persisted) post({ id: me, hello: true }); });
  } catch (e) { /* no BroadcastChannel */ }
  /* 🔓 Allow folder access: shown while a recorded folder needs Chrome's permission again (after a reload). */
  async function checkAccess() {
    const B = window.FileCraftBrowser;
    if (!B || !B.accessNeeded) return;
    let need = [];
    try { need = await B.accessNeeded((window.FileCraftCatalog && window.FileCraftCatalog.state && window.FileCraftCatalog.state.db) || ''); } catch (e) { return; }
    let el = document.getElementById('fc-sl-access');
    if (!need.length) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('button'); el.type = 'button'; el.id = 'fc-sl-access';
      el.style.cssText = 'border:0;border-radius:4px;background:#1e6b8a;color:#fff;font:700 12px/20px system-ui;padding:0 8px;cursor:pointer';
      el.addEventListener('click', async () => {
        const r = await B.allowAccess((window.FileCraftCatalog && window.FileCraftCatalog.state && window.FileCraftCatalog.state.db) || '');
        debugLog('note', 'Folder access allowed for ' + r.ok + ' of ' + r.asked + ' folders');
        if (r.ok) { try { await restoreLibraryRoots(); } catch (e) { /* shown next time */ } render(); }
        checkAccess();
      });
      bar.insertBefore(el, bar.querySelector('.fc-sl-msg'));
    }
    el.textContent = '🔓 Allow folder access (' + need.length + ')';
    el.title = 'Chrome forgets a folder you allowed when the page reloads. Click once to allow reading: ' + need.join(', ') + '. FileCraft only reads; it never writes there.';
  }
  setTimeout(checkAccess, 2500);
  /* 🔗 Reconnect: a recorded folder with no link to the real folder (added with Add folder…, or too big for copies)
     cannot open its files after a reload. One pick in Chrome's folder picker links it again, read only. */
  async function reconnectLib(lib) {
    const B = window.FileCraftBrowser;
    if (typeof window.showDirectoryPicker !== 'function') { toast('This browser cannot link folders. Use Chrome or Edge on the https address.'); return; }
    let handle;
    try { handle = await window.showDirectoryPicker({ id: 'filecraft-reconnect', mode: 'read' }); } catch (e) { return; }
    try {
      const r = await B.reconnect((window.FileCraftCatalog && window.FileCraftCatalog.state && window.FileCraftCatalog.state.db) || '', lib.id, handle);
      toast('“' + r.name + '” is connected to its folder again (' + r.found + ' of ' + r.checked + ' sample files matched). Its files open from there; nothing was copied or written.');
      debugLog('note', 'Reconnected ' + r.name + ': ' + r.found + '/' + r.checked + ' sample files matched');
      try { await restoreLibraryRoots(); } catch (e) { /* next time */ }
      render(); checkLinks(); checkAccess();
      if (window.FileCraftCatalog && window.FileCraftCatalog.refreshLibraries) window.FileCraftCatalog.refreshLibraries();
    } catch (e) { toast((e && e.message) || String(e)); debugLog('error', 'Reconnect: ' + ((e && e.message) || e)); }
  }
  window.FileCraftReconnect = reconnectLib;
  async function checkLinks() {
    const B = window.FileCraftBrowser;
    if (!B || !B.unlinked) return;
    let list = [];
    try { list = await B.unlinked((window.FileCraftCatalog && window.FileCraftCatalog.state && window.FileCraftCatalog.state.db) || ''); } catch (e) { return; }
    let el = document.getElementById('fc-sl-link');
    if (!list.length) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('button'); el.type = 'button'; el.id = 'fc-sl-link';
      el.style.cssText = 'border:0;border-radius:4px;background:#8a3b12;color:#fff;font:700 12px/20px system-ui;padding:0 8px;cursor:pointer';
      el.addEventListener('click', async () => { const l = await B.unlinked((window.FileCraftCatalog && window.FileCraftCatalog.state && window.FileCraftCatalog.state.db) || ''); if (l[0]) reconnectLib(l[0]); });
      bar.insertBefore(el, bar.querySelector('.fc-sl-msg'));
    }
    el.textContent = '🔗 Reconnect ' + list[0].name + (list.length > 1 ? ' (+' + (list.length - 1) + ')' : '');
    el.title = 'Its files open from the folder, but this browser has no link to it. Click, then pick the folder “' + list[0].name + '” once (read only). FileCraft checks it is the same folder; nothing is copied or written.';
  }
  setTimeout(checkLinks, 2600);
  const PH = { reading: 'Reading the folder', listed: 'File scan saved', scanning: 'File scan', saving: 'Saving', done: 'Done' };
  window.addEventListener('fc-scan-progress', (e) => {
    const d = e.detail || {}, ph = d.phase || '';
    const name = ph === 'savelist' ? 'Save List · ' + (d.section || '') : (d.phase === 'scanning' && d.deep) ? 'Identify' : (PH[ph] || ph);
    const idle = !ph || ph === 'done' || ph === 'listed' || ph === 'savelist-done';
    slDot.hidden = idle;
    if (ph === 'savelist-done') { slRun.textContent = 'Idle · last: Save List · ' + (d.section || ''); return; }
    slRun.textContent = name + (d.done != null ? ': ' + Number(d.done).toLocaleString('en-US') + (d.total ? ' of ' + Number(d.total).toLocaleString('en-US') : '') + ' files' : '') + (d.problems ? ' · ' + d.problems + ' problems' : '');
    if (d.current && ph !== 'done') { slMsg.textContent = '⟶ ' + d.current; slMsg.title = d.current; }
    if (ph === 'done') setTimeout(() => { if (slDot.hidden && !/^Idle/.test(slRun.textContent)) slRun.textContent = 'Idle · last: ' + slRun.textContent; }, 4000);
  });
  function toast(msg) {
    debugLog('note', msg);
    const t = $('fc-toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
  }

  /* ---------- floating status bar for folder reading and scans ---------- */
  const scanTasks = new Map();
  let scanSeq = 0;
  let scanHideTimer = 0;
  function scanRender() {
    const bar = $('fc-scanbar');
    const txt = $('fc-scanbar-text');
    if (!bar || !txt) return;
    if (!scanTasks.size) {
      if (bar.classList.contains('on')) {
        clearTimeout(scanHideTimer);
        scanHideTimer = setTimeout(() => { if (!scanTasks.size) bar.classList.remove('on'); }, 400);
      }
      return;
    }
    clearTimeout(scanHideTimer);
    let pick = null;
    for (const t of scanTasks.values()) if (!pick || t.at > pick.at) pick = t;
    txt.textContent = (pick && pick.text) || '';
    bar.classList.toggle('fin', !!(pick && pick.fin));
    bar.classList.toggle('bad', !!(pick && pick.bad));
    let more = $('fc-scanbar-more');
    if (!more) { more = document.createElement('div'); more.id = 'fc-scanbar-more'; more.className = 'fc-scanbar-more'; bar.append(more); }
    more.replaceChildren();
    for (const t of scanTasks.values()) if (t.info) more.append(t.info);
    bar.classList.toggle('has-more', more.childElementCount > 0);
    bar.tabIndex = more.childElementCount ? 0 : -1;
    bar.classList.add('on');
  }

  /* Scans and rescans of library folders say where they stand (event fc-scan-progress from the catalog): the bar shows
     one line; hovering it (or Tab to it) opens the details: phase, files, folders, the file being read, speed, time
     left and what could not be read. A finished scan stays up with its summary for a while. */
  const scanFmt = (n) => Number(n || 0).toLocaleString('en-US');
  const scanTime = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + ' s' : s < 3600 ? Math.floor(s / 60) + ' min ' + (s % 60) + ' s' : Math.floor(s / 3600) + ' h ' + Math.floor((s % 3600) / 60) + ' min'; };
  function scanInfo(d) {
    const box = document.createElement('div');
    box.className = 'fc-scanbar-task';
    const row = (k, v) => { if (v === '' || v == null) return; const r = document.createElement('div'); const a = document.createElement('b'); a.textContent = k; const b = document.createElement('span'); b.textContent = v; r.append(a, b); box.append(r); };
    const phase = { reading: 'Finding files and folders', scanning: 'Reading files (kind, text, fingerprint)', saving: 'Keeping copies in browser storage', done: 'Finished', error: 'Stopped' }[d.phase] || d.phase;
    const h = document.createElement('h4'); h.textContent = d.name || 'Folder'; box.append(h);
    row('Step', phase);
    const took = Date.now() - (d.started || Date.now());
    if (d.phase === 'reading') row('Found', scanFmt(d.done) + ' files in ' + scanFmt(d.folders) + ' folders so far');
    else if (d.total) {
      row('Files', scanFmt(d.done) + ' of ' + scanFmt(d.total) + ' · ' + Math.floor(100 * d.done / d.total) + '%' + (d.reused ? ' · ' + scanFmt(d.reused) + ' unchanged, not read again' : ''));
      if (d.phase !== 'done' && d.done > 0 && took > 1500) { const rate = d.done / (took / 1000); row('Speed', rate.toFixed(rate < 10 ? 1 : 0) + ' files a second · about ' + scanTime((d.total - d.done) / rate * 1000) + ' left'); }
    }
    if (d.folders && d.phase !== 'reading') row('Folders', scanFmt(d.folders));
    row('Time', scanTime(took));
    if (d.current && d.phase !== 'done') row('Now', String(d.current).slice(-90));
    row('Problems', d.problems ? scanFmt(d.problems) + ' could not be read (listed below)' : 'none');
    if (d.errors && d.errors.length) { const ul = document.createElement('ul'); for (const e of d.errors.slice(0, 12)) { const li = document.createElement('li'); li.textContent = String(e).slice(0, 160); ul.append(li); } box.append(ul); }
    if (d.phase === 'done' || d.phase === 'error') row('Note', d.text || '');
    return box;
  }
  function scanProgress(d) {
    if (!d || !d.key) return;
    const key = 'lib:' + d.key;
    const line = d.phase === 'reading' ? 'Finding files in "' + d.name + '"… ' + scanFmt(d.done) + ' files · ' + scanFmt(d.folders) + ' folders'
      : d.phase === 'scanning' ? 'Scanning "' + d.name + '"… ' + scanFmt(d.done) + ' of ' + scanFmt(d.total) + ' files' + (d.problems ? ' · ' + d.problems + ' problems' : '')
      : d.phase === 'saving' ? 'Keeping copies of "' + d.name + '"… ' + scanFmt(d.done) + ' of ' + scanFmt(d.total)
      : d.phase === 'error' ? 'Scan of "' + d.name + '" stopped: ' + (d.text || '')
      : '✓ ' + (d.text || 'Scan of "' + d.name + '" finished');
    const t = scanTasks.get(key) || { at: 0 };
    Object.assign(t, { text: line + ' · hover for details', at: ++scanSeq, info: scanInfo(d), fin: d.phase === 'done', bad: d.phase === 'error' || !!d.problems });
    scanTasks.set(key, t);
    clearTimeout(t.timer);
    if (d.phase === 'done' || d.phase === 'error') t.timer = setTimeout(() => { scanEnd(key); }, d.phase === 'error' || d.problems ? 30000 : 12000);
    scanRender();
  }
  window.addEventListener('fc-scan-progress', (e) => scanProgress(e.detail));
  function scanBegin(key, text) {
    scanTasks.set(key, { text: text || '', at: ++scanSeq });
    scanRender();
  }
  function scanUpdate(key, text) {
    const cur = scanTasks.get(key);
    if (!cur) return;
    cur.text = text || '';
    cur.at = ++scanSeq;
    scanRender();
  }
  function scanEnd(key) {
    if (scanTasks.delete(key)) scanRender();
  }

  /* ---------- text decoding ---------- */
  function decodeWith(which, bytes) {
    try {
      const label = which === 'windows-1252' ? 'windows-1252' : which === 'iso88591' ? 'iso-8859-1' : which;
      return new TextDecoder(label, { fatal: false }).decode(bytes);
    } catch (e) {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
  }
  function decodeText(entry, which) {
    const want = which || state.enc[entry.id] || 'auto';
    if (want !== 'auto') return { text: decodeWith(want, entry.bytes), enc: want };
    const ti = Identify.detectText(entry.bytes);
    const e = ti ? ti.enc : 'utf-8';
    return { text: decodeWith(e, entry.bytes), enc: e, guess: ti ? !!ti.guess : false };
  }

  /* ---------- analysis ---------- */
  async function addFiles(fileList, opts) {
    const byNameOnly = !!(opts && opts.byNameOnly);
    const items = Array.from(fileList || []).map((f) => (f && f.file ? f : { file: f, name: f.name || 'untitled' }));
    if (!items.length) return 0;
    state.home = false;
    let firstId = null;
    let added = 0;
    const already = [];
    for (const it of items) {
      const entry = await analyzeFile(it.file, it.name);
      /* Made test files of alias types share bytes with their target type, so the test-file maker compares names only. */
      const twin = byNameOnly
        ? state.entries.find((e) => e && !e.hidden && e.type !== 'folder' && e.name === entry.name)
        : await findTwinFile(entry);
      if (twin) already.push(twin.name);
      else { state.entries.push(entry); persistEntry(entry); added++; }
      if (firstId === null) firstId = (twin || entry).id;
    }
    toastAlready(already);
    state.active = firstId;
    const first = activeEntry();
    if (first && first.type !== 'folder') state.tab = defaultTabFor(first);
    render();
    const a = activeEntry();
    if (a) $('fc-verdict').scrollIntoView({ block: 'nearest' });
    return added;
  }

  async function dupeInfo(entry) {
    const h = entry.hashes || {};
    return {
      name: String(entry.name || '').split('/').pop(), size: entry.size || 0, mtimeMs: entry.mtime || 0,
      sha256: h.sha256 || '', qhash: entry.big && !entry.remoteUrl ? await window.FileCraftDupes.quickHash(entry.file) : '',
    };
  }
  /* The Case files item holding the same file, if there is one. */
  async function findTwinFile(entry) {
    if (!window.FileCraftDupes || entry.error || entry.remoteUrl) return null;
    const mine = await dupeInfo(entry);
    for (const other of state.entries) {
      if (!other || other.hidden || other.type === 'folder' || other.remoteUrl || other.size !== entry.size) continue;
      if (window.FileCraftDupes.sameFile(mine, await dupeInfo(other))) return other;
    }
    return null;
  }
  async function findTwinFolder(entry) {
    const node = entry.node;
    for (const other of state.entries) {
      if (!other || other.type !== 'folder' || other.name !== entry.name || !other.node) continue;
      try {
        if (node.handle && other.node.handle && await node.handle.isSameEntry(other.node.handle)) return other;
      } catch (e) { /* compare the contents instead */ }
      const mine = window.FileCraftDupes ? window.FileCraftDupes.folderSignature(node.dropFiles) : '';
      if (!mine) continue;
      const theirs = { files: [], dirs: [], errors: [] };
      try { await collectNodeEntries(other.node, '', theirs); } catch (e) { continue; }
      if (window.FileCraftDupes.folderSignature(theirs.files) === mine) return other;
    }
    return null;
  }
  function toastAlready(names) {
    if (!names.length) return;
    toast(names.length === 1 ? '"' + names[0] + '" is already in Case files. Not added again.' : names.length + ' items are already in Case files. Not added again.');
  }

  function bigHashes(preSha256) {
    return { crc32: '', md5: '', sha1: '', sha256: preSha256 || '', big: true };
  }
  async function analyzeFile(file, displayName) {
    const entry = {
      id: ++state.seq, file, name: displayName || file.name || 'untitled', size: file.size || 0, mtime: file.lastModified || Date.now(),
      bytes: null, verdict: null, hashes: null, facts: [], zip: null, zipError: null, error: null, docPromise: null,
      big: false, head: null, remoteUrl: '', fullPath: (file && file.fullPath) || '',
    };
    try {
      if ((typeof file.remoteHeadUrl === 'string' && file.remoteHeadUrl) || (file.size || 0) > BIG_FILE_BYTES) {
        /* Large file: read only the first part. Never load all bytes into memory. */
        entry.big = true;
        let head;
        if (file.remoteHeadUrl) {
          entry.remoteUrl = file.remoteUrl || '';
          const res = await fetch(file.remoteHeadUrl);
          if (!res.ok) throw new Error('The file is no longer on disk. Scan the source again.');
          head = new Uint8Array(await res.arrayBuffer());
          entry.size = Number(file.size) || head.length;
        } else {
          head = new Uint8Array(await file.slice(0, Math.min(BIG_SAMPLE_BYTES, file.size)).arrayBuffer());
          entry.size = file.size;
        }
        entry.head = head;
        entry.verdict = Identify.identify(head, entry.name);
        entry.hashes = bigHashes(file.preSha256 || '');
        entry.facts = await collectFacts(entry);
        return entry;
      }
      const buf = await file.arrayBuffer();
      entry.bytes = new Uint8Array(buf);
      entry.size = entry.bytes.length;
      let zipNames = null;
      if (Zip.isZip(entry.bytes)) {
        try { entry.zip = Zip.read(entry.bytes); zipNames = entry.zip.entries.map((e) => e.name); }
        catch (e) { entry.zipError = e.message || String(e); }
      }
      entry.verdict = Identify.identify(entry.bytes, entry.name, { zipNames });
      const h = { crc32: Hash.crc32Hex(entry.bytes), md5: Hash.md5Hex(entry.bytes), sha1: '', sha256: '' };
      try {
        h.sha1 = await Hash.sha1Hex(entry.bytes);
        h.sha256 = await Hash.sha256Hex(entry.bytes);
      } catch (e) { h.error = e.message || String(e); }
      entry.hashes = h;
      entry.facts = await collectFacts(entry);
    } catch (e) {
      entry.error = e.message || String(e);
      if (!entry.verdict) entry.verdict = Identify.identify(new Uint8Array(0), entry.name);
    }
    return entry;
  }

  async function probeImage(bytes, mime) {
    return new Promise((resolve) => {
      let url = null;
      try { url = URL.createObjectURL(new Blob([bytes], { type: mime || 'application/octet-stream' })); } catch (e) { resolve(null); return; }
      const img = new Image();
      let done = false;
      const fin = (r) => { if (done) return; done = true; URL.revokeObjectURL(url); resolve(r); };
      img.onload = () => fin(img.naturalWidth ? { w: img.naturalWidth, h: img.naturalHeight } : null);
      img.onerror = () => fin(null);
      setTimeout(() => fin(null), 8000);
      img.src = url;
    });
  }

  async function collectFacts(entry) {
    const facts = [];
    const v = entry.verdict, b = entry.bytes;
    if (v.sub) {
      for (const k of Object.keys(v.sub)) {
        const val = v.sub[k];
        if (val === undefined || val === null || val === '') continue;
        const label = k === 'format' ? 'Binary format' : k === 'machine' ? 'Machine' : k === 'dll' ? 'Kind' : k === 'bits' ? 'Word size' : k === 'endian' ? 'Byte order' : k === 'type' ? 'Binary type' : k === 'brand' ? 'Brand' : k === 'version' ? 'Version' : k === 'id3' ? 'ID3 tag' : k === 'encrypted' ? 'Password lock' : k === 'major' ? 'Class version' : k === 'fat' ? 'Universal binary' : k;
        facts.push([label, typeof val === 'boolean' ? (val ? 'yes' : 'no') : String(val)]);
      }
    }
    if (entry.big) {
      facts.push(['Read', 'First ' + Hash.size((entry.head || EMPTY_BYTES).length) + ' of ' + Hash.size(entry.size) + ' — the file is larger than ' + Hash.size(BIG_FILE_BYTES) + '. FileCraft does not load all of it into the browser.']);
    }
    if (v.kind === 'image' && !entry.big) {
      const dim = await probeImage(b, v.mime);
      if (dim) facts.push(['Pixels', dim.w + ' × ' + dim.h]);
    }
    if (!entry.big && (v.kind === 'text' || v.kind === 'code' || v.kind === 'mail')) {
      const d = decodeText(entry, 'auto');
      const text = d.text;
      const lines = text.split(/\r\n|\r|\n/).length;
      const words = (text.match(/\S+/g) || []).length;
      facts.push(['Encoding', encName(d.enc) + (d.guess ? ' (best guess)' : '')]);
      facts.push(['Text size', lines.toLocaleString('en-US') + ' lines · ' + words.toLocaleString('en-US') + ' words · ' + text.length.toLocaleString('en-US') + ' characters']);
      if (v.ext === 'csv' || v.ext === 'tsv') {
        const t = Tables.parseAuto(text);
        facts.push(['Table', t.rowCount + ' rows × ' + t.colCount + ' columns (separator "' + (t.delim === '\t' ? 'tab' : t.delim) + '")']);
      }
    }
    if (entry.zip) {
      const z = entry.zip;
      const files = z.entries.filter((e) => !e.dir);
      const dirs = z.entries.filter((e) => e.dir).length;
      const total = files.reduce((s, e) => s + e.size, 0);
      const packed = files.reduce((s, e) => s + e.csize, 0);
      facts.push(['Archive', files.length + ' file' + (files.length === 1 ? '' : 's') + (dirs ? ' · ' + dirs + ' folder' + (dirs === 1 ? '' : 's') : '')]);
      facts.push(['Unpacked size', Hash.size(total) + (packed ? ' · packed to ' + Hash.size(packed) + ' (' + (total ? Math.round((1 - packed / total) * 100) : 0) + '% smaller)' : '')]);
      const encd = files.filter((e) => e.encrypted).length;
      if (encd) facts.push(['Password lock', encd + ' entr' + (encd === 1 ? 'y is' : 'ies are') + ' encrypted']);
    }
    return facts;
  }

  /* ---------- verdict ---------- */
  function chipOf(v) { return (v.ext || (v.kind === 'other' ? '?' : v.kind)).toUpperCase().slice(0, 5); }
  function verdictSentence(v) {
    const ne = v.nameExt;
    if (!v.ext && v.kind === 'other') {
      if (ne) return 'No known signature in the bytes. The name ends in .' + ne + ', but the bytes do not prove that type.';
      return 'No known signature in the bytes. This may be raw data, a rare format, or a damaged file.';
    }
    if (v.confidence === 'guess' && v.via === 'extension') {
      return 'Only the name says ' + v.family + '. The bytes have no signature for this type' + (ne ? ' (.' + ne + ')' : '') + '.';
    }
    const say = 'The bytes say ' + v.family + ' (' + v.mime + ').';
    if (v.nameMatches === true) return say + ' The name agrees (.' + ne + ').';
    if (v.nameMatches === false) return say + ' The name ends in .' + ne + ', so the name is wrong: the file is mislabeled.' + (v.ext ? ' Use the .' + v.ext + ' name.' : '');
    if (ne) return say + ' The name ends in .' + ne + ', which gives no clue.';
    return say + ' The name has no extension.';
  }
  const LIB_ADD_BTN = '<button class="btn sm" type="button" data-action="library-add" title="Put this on a Library shelf: music, video, books, comics, magazines or newspapers">Add to Library…</button>';
  /* The Library shelf a file is on, shown beside its Temp / in "database" chip. */
  const shelfOf = (name, size, path) => window.FileCraftLibrary && window.FileCraftLibrary.placed(name, size, path);
  function shelfChip(name, size, path) {
    const p = shelfOf(name, size, path);
    return p ? '<span class="fc-tshelf" title="On the Library ' + esc(p.label) + ' shelf">' + esc(p.label) + '</span> ' : '';
  }
  function onShelfHTML(entry) {
    const p = entry && entry.type !== 'folder' && entry.file && shelfOf(entry.file.name, entry.size, entry.name);
    if (!p) return '';
    return 'Library: <span class="fc-tshelf">' + esc(p.label) + '</span> ' +
      '<button class="btn sm" type="button" data-action="library-go" data-mode="read">' + (p.play ? 'Play' : 'Read') + '</button> ' +
      '<button class="btn sm" type="button" data-action="library-go">Show on shelf</button>';
  }
  /* Opened from the Library and already listed: select it rather than add a second copy. */
  function showListed(file) {
    const have = state.entries.find((e) => e && e.type !== 'folder' && (e.file === file || (e.file && e.file.name === file.name && e.size === file.size && e.mtime === file.lastModified)));
    if (have) { state.home = false; state.active = have.id; state.tab = defaultTabFor(have); render(); return true; }
    for (const folderEntry of state.entries) {
      if (!folderEntry || folderEntry.type !== 'folder') continue;
      const nodes = [folderEntry.node];
      while (nodes.length) {
        const node = nodes.pop();
        const rec = (node.files || []).find((f) => f.file === file);
        if (rec) { expandTreePath(folderEntry, node.relPath); openFolderFile(folderEntry, node, rec); return true; }
        nodes.push(...(node.dirs || []));
      }
    }
    return false;
  }
  function verdictHTML(entry) {
    const v = entry.verdict;
    const kind = Identify.KINDS[v.kind] || Identify.KINDS.other;
    const pill = v.nameMatches === true ? ['ok', 'Name agrees'] : v.nameMatches === false ? ['bad', 'Name disagrees'] : ['dim', v.nameExt ? 'Name gives no clue' : 'No extension'];
    const guess = v.confidence === 'guess' ? '<span class="fc-pill warn" title="Only the file name suggests this type">Name only</span>' : '';
    const fixBtn = v.mismatch && v.ext ? '<button class="btn sm" data-action="convert" data-conv="rename" title="Save a copy with the right extension">Save as .' + esc(v.ext) + '</button>' : '';
    return (entry.type !== 'folder' && entry.file && ALBUM_EXTS.test(entry.name) ? coverSlotHTML(() => coverUrlForFile(entry.file), 'fc-cov-hero') : '') +
      '<span class="fc-chip" style="--k:' + kind.color + '">' + esc(chipOf(v)) + '</span>' +
      '<div class="fc-vtext">' +
      '<h2 title="' + esc(entry.name) + '">' + esc(entry.name) + '</h2>' +
      '<p class="fc-vline"><strong>' + esc(v.family) + '</strong> · ' + esc(v.mime) + ' · ' + Hash.size(entry.size) + '</p>' +
      '<p class="fc-say' + (v.mismatch ? ' bad' : '') + '">' + esc(verdictSentence(v)) + '</p>' +
      '<p class="fc-vline fc-onshelf">' + onShelfHTML(entry) + '</p>' +
      '</div>' +
      '<div class="fc-vflags"><span class="fc-pill ' + pill[0] + '">' + pill[1] + '</span>' + guess + fixBtn + '</div>';
  }

  /* ---------- dropped folders ---------- */
  function readDirEntries(reader) {
    return new Promise((resolve) => {
      const all = [];
      const step = () => {
        try {
          reader.readEntries((batch) => {
            if (!batch || !batch.length) { resolve({ entries: all, error: '' }); return; }
            for (const b of batch) all.push(b);
            step();
          }, (err) => resolve({ entries: all, error: (err && err.message) || 'Could not read this folder.' }));
        } catch (err) { resolve({ entries: all, error: (err && err.message) || 'Could not read this folder.' }); }
      };
      step();
    });
  }
  function entryAsFile(entry) {
    return new Promise((resolve, reject) => {
      try { entry.file(resolve, reject); } catch (err) { reject(err); }
    });
  }
  function makeFolderNode(name, relPath, path, entry, parent, depth) {
    return { name, relPath, path, entry, parent, depth, handle: null, loaded: false, loading: false, error: '', dirs: [], files: [] };
  }
  /* List a real File System Access folder handle (from a dropped folder or the folder picker). */
  async function listDirHandle(handle) {
    const entries = [];
    try {
      if (!handle || typeof handle.values !== 'function') return { entries: entries, error: 'This folder cannot be opened.' };
      for await (const h of handle.values()) {
        if (!h) continue;
        if (h.kind === 'directory') entries.push({ name: h.name, isDirectory: true, isFile: false, handle: h });
        else {
          entries.push({ name: h.name, isDirectory: false, isFile: true, handle: h, file: (ok, err) => { h.getFile().then(ok, (e) => { if (err) err(e); }); } });
        }
      }
      return { entries: entries, error: '' };
    } catch (e) { return { entries: entries, error: (e && e.message) || 'Could not read this folder.' }; }
  }
  function loadFolderNode(node) {
    if (!node || node.loaded) return Promise.resolve();
    if (node.loading) return node.loadPromise || Promise.resolve();
    if (node.depth > FOLDER_DEPTH_LIMIT) { node.error = 'This folder is nested too deep to show.'; node.loaded = true; return Promise.resolve(); }
    node.loading = true;
    resetFolderCovers(node);
    node._folderCoverLimit = 0;
    const scanKey = 'node:' + (node.path || node.name || 'folder');
    const scanLabel = node.path || node.name || 'folder';
    let scanFound = 0;
    node.loadPromise = (async () => {
      scanBegin(scanKey, 'Reading folder "' + scanLabel + '"…');
      try {
        if (!node.handle && (!node.entry || !node.entry.createReader)) { node.error = 'This folder cannot be opened.'; return; }
        const res = node.handle ? await listDirHandle(node.handle) : await readDirEntries(node.entry.createReader());
        if (res.error) node.error = res.error;
        const sorted = res.entries.sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true, sensitivity: 'base' }));
        const dirs = [];
        const files = [];
        for (const ch of sorted) {
          const rel = node.relPath ? node.relPath + '/' + ch.name : ch.name;
          const childPath = node.path + '/' + ch.name;
          if (ch.isDirectory) {
            const child = makeFolderNode(ch.name, rel, childPath, ch, node, node.depth + 1);
            child.handle = ch.handle || null;
            if (ch.fcCounts) child.fcCounts = ch.fcCounts;
            dirs.push(child);
          } else if (ch.isFile) {
            try {
              const file = await entryAsFile(ch);
              files.push({ type: 'file', name: ch.name, file, size: file.size || 0, mtime: file.lastModified || 0, path: childPath });
            } catch (e) {
              files.push({ type: 'file', name: ch.name, file: null, size: 0, mtime: 0, path: childPath, error: 'Could not read this file' + (e && e.message ? ': ' + e.message : '.') });
            }
            scanFound++;
            if (scanFound % 8 === 0) scanUpdate(scanKey, 'Reading folder "' + scanLabel + '"… ' + scanFound.toLocaleString('en-US') + ' files found');
          }
        }
        node.dirs = dirs;
        node.files = files;
      } catch (e) {
        node.error = (e && e.message) || String(e) || 'Could not read this folder.';
      } finally {
        node.loading = false;
        node.loaded = true;
        scanEnd(scanKey);
      }
    })();
    return node.loadPromise;
  }
  function findFolderNode(root, rel) {
    let node = root;
    const parts = String(rel || '').split('/').filter(Boolean);
    for (const part of parts) {
      if (!node || !node.dirs) return null;
      const next = node.dirs.find((d) => d.name === part);
      if (!next) return null;
      node = next;
    }
    return node;
  }
  /* Bytes of a loaded folder tree, or -1 when a part is not loaded or not readable. */
  function nodeBytes(node) {
    if (!node || !node.loaded) return -1;
    let total = 0;
    for (const f of node.files || []) { if (!f.file) return -1; total += Number(f.size) || 0; }
    for (const d of node.dirs || []) { const sub = nodeBytes(d); if (sub < 0) return -1; total += sub; }
    return total;
  }
  function folderMetaLine(node) {
    const base = folderMetaText(node).replace(/^Folder · /, '');
    const bytes = nodeBytes(node);
    return node.loaded && bytes > 0 && !/empty|could not/.test(base) ? base + ' · ' + Hash.size(bytes) : base;
  }
  function folderMetaText(node) {
    if (!node) return 'Folder';
    if (node.error) return 'Folder · could not read';
    const c = Counts && Counts.nodeCounts(node);
    if (c) return 'Folder · ' + Counts.describe(c);
    if (!node.loaded) return 'Folder';
    const dirs = node.dirs.length, files = node.files.length;
    if (!dirs && !files) return 'Folder · empty';
    const bits = [];
    if (dirs) bits.push(dirs + ' folder' + (dirs === 1 ? '' : 's'));
    if (files) bits.push(files + ' file' + (files === 1 ? '' : 's'));
    return 'Folder · ' + bits.join(' · ');
  }
  /* Known files, folders and tree counts for a folder tree built from a file list. */
  function countFolderTree(d) {
    if (!d || !d.isDirectory || !d.children) return null;
    let files = 0, folders = 0, treeFiles = 0, treeFolders = 0;
    for (const ch of d.children.values()) {
      if (ch.isDirectory) { folders++; const c = countFolderTree(ch); treeFiles += c.treeFiles; treeFolders += 1 + c.treeFolders; }
      else { files++; treeFiles++; }
    }
    d.fcCounts = { files, folders, treeFiles, treeFolders, complete: true };
    return d.fcCounts;
  }
  /* Build a folder entry tree from files with paths relative to the root folder. */
  function folderEntryFromData(rootName, items) {
    const files = Array.from(items || []);
    if (!files.length) return null;
    const root = { name: rootName, isDirectory: true, isFile: false, children: new Map() };
    const ensureDir = (dir, name) => {
      if (!dir.children.has(name)) dir.children.set(name, { name, isDirectory: true, isFile: false, children: new Map() });
      return dir.children.get(name);
    };
    for (const x of files) {
      const parts = String(x.rel || (x.file && x.file.name) || '').split('/').filter(Boolean);
      if (!parts.length) continue;
      let dir = root;
      for (let i = 0; i < parts.length - 1; i++) dir = ensureDir(dir, parts[i]);
      const leafName = parts[parts.length - 1];
      dir.children.set(leafName, { name: leafName, isDirectory: false, isFile: true, dir, fileData: x.file });
    }
    const wrap = (d, fullPath) => {
      d.fullPath = fullPath;
      if (!d.isDirectory) {
        const data = d.fileData;
        delete d.fileData;
        d.file = (ok) => { setTimeout(() => ok(data), 0); };
        return;
      }
      d.createReader = () => {
        let done = false;
        const list = Array.from(d.children.values()).sort((a, b) =>
          (a.isDirectory === b.isDirectory ? 0 : a.isDirectory ? -1 : 1) ||
          String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' }));
        return { readEntries(ok) { setTimeout(() => { if (done) ok([]); else { done = true; ok(list); } }, 0); } };
      };
      for (const ch of d.children.values()) wrap(ch, fullPath + '/' + ch.name);
    };
    countFolderTree(root);
    wrap(root, '/' + rootName);
    return root;
  }
  /* Build a folder entry tree from a folder picker file list (webkitRelativePath). */
  function folderEntryFromFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return null;
    const firstParts = String(files[0].webkitRelativePath || '').split('/').filter(Boolean);
    const rootName = firstParts.length > 1 ? firstParts[0] : 'Folder';
    const items = [];
    for (const f of files) {
      const parts = String(f.webkitRelativePath || (rootName + '/' + f.name)).split('/').filter(Boolean);
      if (parts.length && parts[0] === rootName) parts.shift();
      if (!parts.length) continue;
      items.push({ file: f, rel: parts.join('/') });
    }
    return folderEntryFromData(rootName, items);
  }
  /* Drag-drop fallback: read a dropped folder handle when the entry API is missing. */
  async function walkDropDirHandle(dir, prefix, out) {
    try {
      for await (const h of dir.values()) {
        const rel = prefix + h.name;
        if (h.kind === 'directory') await walkDropDirHandle(h, rel + '/', out);
        else { try { out.push({ file: await h.getFile(), rel }); } catch (e) { /* skip an unreadable file */ } }
      }
    } catch (e) { /* skip an unreadable folder */ }
  }
  function dropRootEntry(handle, files) {
    if (handle.kind === 'directory') {
      const root = folderEntryFromData(handle.name || 'Folder', files) || { name: handle.name || 'Folder', isDirectory: true, isFile: false };
      root.handle = handle;
      root.dropFiles = files || [];
      return root;
    }
    const f = files[0] && files[0].file;
    if (!f) return null;
    return { name: f.name || handle.name || 'file', isFile: true, isDirectory: false, file: (ok) => setTimeout(() => ok(f), 0) };
  }
  async function addDroppedRoots(roots) {
    const items = [];
    let skipped = 0;
    for (const root of roots) {
      if (root && root.isDirectory) {
        const name = root.name || 'Folder';
        const node = makeFolderNode(name, '', name, root, null, 0);
        node.handle = root.handle || null;
        node.dropFiles = root.dropFiles || [];
        if (root.fcCounts) node.fcCounts = root.fcCounts;
        const entry = {
          id: ++state.seq, type: 'folder', name, node, openPath: '',
          file: null, size: 0, mtime: Date.now(), verdict: null, hashes: null, facts: [], zip: null, zipError: null,
          error: null, docPromise: null,
        };
        items.push({ kind: 'folder', entry });
      } else if (root && root.isFile) {
        try { const file = await entryAsFile(root); items.push({ kind: 'file', file, name: root.name || file.name || 'untitled' }); }
        catch (err) { skipped++; }
      } else skipped++;
    }
    if (!items.length) {
      if (skipped) toast('Could not read the dropped item' + (skipped === 1 ? '.' : 's.'));
      return;
    }
    let firstId = null;
    const already = [];
    for (const it of items) {
      const entry = it.kind === 'folder' ? it.entry : await analyzeFile(it.file, it.name);
      const twin = it.kind === 'folder' ? await findTwinFolder(entry) : await findTwinFile(entry);
      if (twin) already.push(twin.name);
      else {
        state.entries.push(entry);
        persistEntry(entry);
        if (it.kind === 'folder' && entry.node && entry.node.handle) rememberDroppedFolder(entry, entry.node.handle, entry.node.dropFiles || []);
      }
      if (firstId === null) firstId = (twin || entry).id;
    }
    state.home = false;
    state.active = firstId;
    const first = activeEntry();
    if (first && first.type === 'folder') state.expanded.add(keyFolder(first.id, ''));
    else if (first) state.tab = defaultTabFor(first);
    render();
    const a = activeEntry();
    if (a) $('fc-verdict').scrollIntoView({ block: 'nearest' });
    if (skipped) toast('Skipped ' + skipped + ' item' + (skipped === 1 ? '' : 's') + ' that could not be read.');
    else toastAlready(already);
  }
  function expandTreePath(entry, rel) {
    if (!entry || entry.type !== 'folder') return;
    state.expanded.add(keyFolder(entry.id, ''));
    let acc = '';
    for (const part of String(rel || '').split('/').filter(Boolean)) {
      acc = acc ? acc + '/' + part : part;
      state.expanded.add(keyFolder(entry.id, acc));
    }
  }
  async function openFolderFile(folderEntry, node, fileRec) {
    if (!folderEntry || !node || !fileRec) return;
    if (!fileRec.file) {
      /* After a reload Chrome must be asked again for the folder: ask now (this is a click), then read the folder again. */
      const B = window.FileCraftBrowser;
      if (folderEntry.linkKey && B && B.allowAccess) {
        try {
          const r = await B.allowAccess((window.FileCraftCatalog && window.FileCraftCatalog.state && window.FileCraftCatalog.state.db) || '');
          if (r.ok) { node.loaded = false; node.loadPromise = null; await loadFolderNode(node); render(); checkAccess(); const again = (node.files || []).find((f) => f.name === fileRec.name); if (again && again.file) return openFolderFile(folderEntry, node, again); }
        } catch (e) { /* fall through to the message */ }
      }
      toast(fileRec.error || 'Could not read this file.');
      return;
    }
    state.home = false;
    const existing = state.entries.find((e) => e && e.type !== 'folder' && e.sourceFile === fileRec);
    if (existing) { state.active = existing.id; state.tab = defaultTabFor(existing); render(); return; }
    toast('Opening ' + fileRec.name + '…');
    const entry = await analyzeFile(fileRec.file, fileRec.path);
    entry.sourceFile = fileRec;
    entry.hidden = true;
    const hf = folderEntry.node && folderEntry.node.histFolderId;
    if (hf) entry.viewSource = { folderId: hf, rel: node.relPath ? node.relPath + '/' + fileRec.name : fileRec.name, folderName: folderEntry.node.name || '' };
    state.entries.push(entry);
    state.active = entry.id;
    state.tab = defaultTabFor(entry);
    render();
  }

  /* ---------- tree selection, databases and temp items ---------- */
  function keyRoot(id) { return 'r|' + id; }
  function keyFolder(id, rel) { return 'f|' + id + '|' + encodeURIComponent(rel || ''); }
  function keyFile(id, rel, index) { return 'x|' + id + '|' + encodeURIComponent(rel || '') + '|' + index; }
  function rowKeyOf(btn) {
    if (!btn) return '';
    if (btn.dataset && btn.dataset.key) return btn.dataset.key;
    const row = btn.closest && btn.closest('.fc-fold-row, .fc-item');
    return row && row.dataset.key ? row.dataset.key : '';
  }
  function savedBadgeHTML(dbName, ok) {
    if (!ok) return '<span class="fc-tsave temp" title="Temporary: not in a database. Right-click to put it in one.">Temp</span>';
    return '<span class="fc-tsave ok" title="Saved in database &quot;' + esc(dbName) + '&quot;.">in "' + esc(dbName) + '"</span>';
  }
  /* ---------- what-is-where: one item in several databases ---------- */
  function cleanSavedRecs(list) {
    const out = [];
    for (const r of list || []) {
      if (!r) continue;
      if (typeof r === 'string') { if (r) out.push({ slug: '', name: r, libId: 0 }); continue; }
      if (typeof r === 'object' && (r.name || r.slug)) out.push({ slug: String(r.slug || ''), name: String(r.name || r.slug || ''), libId: Number(r.libId) || 0 });
    }
    return out;
  }
  function savedList(entry) {
    if (!entry) return [];
    if (Array.isArray(entry.savedIn)) return cleanSavedRecs(entry.savedIn);
    if (entry.savedTo || entry.savedSlug) return [{ slug: entry.savedSlug || '', name: entry.savedTo || entry.savedSlug || '', libId: 0 }];
    return [];
  }
  function syncLegacySaved(entry) {
    const list = savedList(entry);
    entry.savedIn = list;
    if (list.length) { entry.savedTo = list[list.length - 1].name; entry.savedSlug = list[list.length - 1].slug; }
    else { entry.savedTo = ''; entry.savedSlug = ''; }
  }
  function mapSavedList(val) { return cleanSavedRecs(Array.isArray(val) ? val : (typeof val === 'string' ? [val] : [])); }
  function withSavedRec(current, rec) {
    const list = mapSavedList(current).filter((r) => !((rec.slug && r.slug === rec.slug) || (!rec.slug && r.name === rec.name)));
    list.push({ slug: rec.slug || '', name: rec.name || rec.slug || '', libId: Number(rec.libId) || 0 });
    return list;
  }
  function withoutSavedDb(current, slug, name) {
    return mapSavedList(current).filter((r) => !((slug && r.slug === slug) || (name && r.name === name)));
  }
  function savedChipsHTML(list, showTemp) {
    const arr = cleanSavedRecs(list);
    if (!arr.length) return showTemp ? savedBadgeHTML('', false) : '';
    return '<span class="fc-tsaves">' + arr.map((r) => savedBadgeHTML(r.name, true)).join('') + '</span>';
  }
  /* Inline storage chips at the start of a row's second line: Temp (not in a database) or each database with a copy. */
  function savedChipsInline(list, showTemp) {
    const arr = cleanSavedRecs(list);
    if (!arr.length) return showTemp ? savedBadgeHTML('', false) + ' ' : '';
    return '<span class="fc-tsaves">' + arr.map((r) => savedBadgeHTML(r.name, true)).join('') + '</span> ';
  }
  function itemSavedRecs(it) {
    if (!it) return [];
    if (it.kind === 'root') return savedList(it.entry);
    if (it.kind === 'folder') return mapSavedList(it.entry.savedPaths && it.entry.savedPaths.get(it.node.relPath));
    if (it.kind === 'file') {
      const rel = (it.node.relPath ? it.node.relPath + '/' : '') + it.fileRec.name;
      return mapSavedList(it.entry.savedFiles && it.entry.savedFiles.get(rel));
    }
    return [];
  }
  function itemSourceName(it) {
    if (!it) return '';
    if (it.kind === 'root') return it.entry.name || '';
    if (it.kind === 'folder') return it.node.name || '';
    return it.fileRec.name || '';
  }
  function tempEntries() {
    return state.entries.filter((e) => e && !e.hidden && savedList(e).length === 0);
  }
  function savedForRoot(e) { const l = savedList(e); return l.length ? l[l.length - 1].name : ''; }

  /* ---------- temp that stays: case files kept in this browser ---------- */
  const TEMP_MAX_FILES = 4000;
  const TEMP_MAX_BYTES = 400 * 1024 * 1024;
  function tempDbLabel() {
    const cat = window.FileCraftCatalog;
    try { if (cat && cat.tempDbName) return cat.tempDbName(); } catch (e) { /* use the default label */ }
    return 'Temp — this browser';
  }
  /* Every folder added in the Explorer is also recorded in the database in use (File library), as an index of every
     folder and file, used or not, so the File library, the Library and search all see the same files. */
  async function indexIntoDb(entry) {
    const B = window.FileCraftBrowser;
    if (!B || !B.addFolderFromFiles || entry.linkKey || entry.indexed || entry.type !== 'folder' || !entry.node) return;
    entry.indexed = true; entry.indexError = ''; entry.indexStep = 'Reading the folder…';
    updateTempNote();
    const files = [];
    const walk = async (node, rel) => {
      if (!node.loaded) await loadFolderNode(node);
      for (const f of node.files || []) if (f.file instanceof Blob) files.push({ file: f.file, rel: (rel ? rel + '/' : '') + f.name });
      if (files.length % 200 < (node.files || []).length) { entry.indexStep = 'Reading the folder: ' + files.length.toLocaleString('en-US') + ' files found…'; updateTempNote(); }
      for (const d of node.dirs || []) await walk(d, (rel ? rel + '/' : '') + d.name);
    };
    try {
      await walk(entry.node, '');
      if (!files.length) return;
      let slug = '';
      try { const cat = window.FileCraftCatalog; slug = (cat && cat.state && cat.state.db) || ''; } catch (e) { /* the database in use */ }
      toast('Recording ' + files.length.toLocaleString('en-US') + ' files of “' + entry.name + '” in the File library…');
      /* On a secure page (https) a dropped folder comes with a link to the real folder: the database keeps that link,
         so every file opens again after a reload, straight from where it lives; nothing is copied. */
      entry.indexStep = 'Starting to record ' + files.length.toLocaleString('en-US') + ' files…'; updateTempNote();
      /* The Explorer has already read the folder, so the database gets that list (no second walk). On a secure page the
         link to the real folder goes with it, read only, so the files open again after a reload. A folder Temp could
         hold without a link keeps copies of its files; a very large one is read only at the start of each file. */
      const handle = entry.node && entry.node.handle && entry.node.handle.kind === 'directory' ? entry.node.handle : null;
      const bytes = files.reduce((t, x) => t + (x.file.size || 0), 0);
      const indexOnly = files.length > TEMP_MAX_FILES || bytes > TEMP_MAX_BYTES;
      const lib = await B.addFolderFromFiles(entry.name, { files, dirs: [] }, slug, () => {}, { indexOnly, handle, keepAll: true });
      toast('“' + entry.name + '” is in the File library: ' + (lib.fileCount || files.length).toLocaleString('en-US') + ' files in ' + (lib.folderCount || 0).toLocaleString('en-US') + ' folders.');
      if (window.FileCraftCatalog && window.FileCraftCatalog.refreshLibraries) window.FileCraftCatalog.refreshLibraries();
      /* From now on the Explorer shows the database's copy (it survives a refresh); the tab-only one goes. */
      await restoreLibraryRoots();
      if (state.entries.some((e) => e.linkKey && e.name === entry.name)) {
        const i = state.entries.indexOf(entry);
        if (i >= 0) {
          state.entries.splice(i, 1);
          if (state.active === entry.id) state.active = (state.entries.find((e) => e.linkKey && e.name === entry.name) || {}).id || null;
          if (entry.tempKey && window.FileCraftCatalog && window.FileCraftCatalog.tempDelete) Promise.resolve(window.FileCraftCatalog.tempDelete(entry.tempKey)).catch(() => {});
          entry.tempRemoved = true;
          render();
        }
      }
    } catch (e) {
      const msg = (e && e.message) || String(e);
      if (/already in database/i.test(msg)) { entry.indexStep = 'Already in the database.'; }
      else { entry.indexError = msg; entry.indexed = false; toast('Could not record “' + entry.name + '” in the File library: ' + msg); }
      updateTempNote();
    }
  }
  /* While a folder is being recorded, the note says how far it has got. */
  window.addEventListener('fc-scan-progress', (e) => {
    const d = e.detail || {}, el = $('fc-temp-note');
    if (!el || !state.entries.some((x) => x.indexed && !x.linkKey) || (!d.total && d.phase !== 'reading')) return;
    if (d.phase === 'reading' && d.done) { el.hidden = false; el.className = 'fc-temp-note'; el.innerHTML = '<b>Reading the folder: ' + d.done.toLocaleString('en-US') + ' files found so far…</b> Then each file is recorded; keep this tab open.'; return; }
    if (d.phase === 'scanning' && !d.deep) { el.hidden = false; el.className = 'fc-temp-note'; el.innerHTML = '<b>File scan: ' + (d.done || 0).toLocaleString('en-US') + ' of ' + d.total.toLocaleString('en-US') + ' files…</b>'; }
  });
  function persistEntry(entry) {
    indexIntoDb(entry);
    const cat = window.FileCraftCatalog;
    if (!cat || typeof cat.tempPut !== 'function' || !entry || entry.hidden) return;
    if (entry.tempKey) { persistEntrySaved(entry); return; }
    if (entry.tempSkip) return;
    (async () => {
      try {
        const rec = { kind: entry.type === 'folder' ? 'folder' : 'file', name: entry.name, mtime: entry.mtime || Date.now(), seq: entry.id, fullPath: entry.fullPath || '' };
        if (entry.type === 'folder') {
          const budget = { files: 0, bytes: 0, over: false };
          const tree = await serializeStoredNode(entry.node, budget);
          if (!tree || budget.over) {
            entry.tempSkip = true;
            if (!state.tempWarned) {
              state.tempWarned = true;
              toast('This folder is too large to keep in Temp (' + TEMP_MAX_FILES.toLocaleString('en-US') + ' files or ' + Hash.size(TEMP_MAX_BYTES) + ' at most), so copies of its files are not kept; it is still recorded in the database and opens from its folder.');
            }
            return;
          }
          rec.tree = tree; rec.size = budget.bytes;
        } else { rec.blob = !entry.big && entry.file instanceof Blob ? entry.file : null; rec.size = entry.size || 0; if (entry.big) rec.big = true; }
        const sl0 = savedList(entry);
        rec.savedIn = sl0;
        rec.savedTo = sl0.length ? sl0[sl0.length - 1].name : ''; rec.savedSlug = sl0.length ? sl0[sl0.length - 1].slug : '';
        if (entry.savedPaths && entry.savedPaths.size) rec.savedPaths = Array.from(entry.savedPaths);
        if (entry.savedFiles && entry.savedFiles.size) rec.savedFiles = Array.from(entry.savedFiles);
        const key = await cat.tempPut(rec);
        entry.tempKey = key;
        if (entry.tempRemoved) { Promise.resolve(cat.tempDelete(key)).catch(() => {}); return; }
        updateTempNote();
      } catch (e) {
        if (!state.tempWarned) {
          state.tempWarned = true;
          toast('Temp could not be saved in this browser: ' + ((e && e.message) || e));
        }
      }
    })();
  }
  function persistEntrySaved(entry) {
    const cat = window.FileCraftCatalog;
    if (!cat || typeof cat.tempUpdate !== 'function' || !entry || !entry.tempKey) return;
    const sl = savedList(entry);
    Promise.resolve(cat.tempUpdate(entry.tempKey, {
      savedIn: sl,
      savedTo: sl.length ? sl[sl.length - 1].name : '', savedSlug: sl.length ? sl[sl.length - 1].slug : '',
      savedPaths: entry.savedPaths && entry.savedPaths.size ? Array.from(entry.savedPaths) : null,
      savedFiles: entry.savedFiles && entry.savedFiles.size ? Array.from(entry.savedFiles) : null,
    })).catch(() => {});
  }
  async function serializeStoredNode(node, budget) {
    if (!node) return null;
    if (!node.loaded) await loadFolderNode(node);
    const out = { name: node.name, dirs: [], files: [] };
    for (const d of node.dirs || []) {
      const sub = await serializeStoredNode(d, budget);
      if (!sub || budget.over) return null;
      out.dirs.push(sub);
    }
    for (const f of node.files || []) {
      if (!f.file) { out.files.push({ name: f.name, size: f.size || 0, mtime: f.mtime || 0, error: f.error || 'Could not read this file.' }); continue; }
      budget.files++; budget.bytes += f.size || 0;
      if (budget.files > TEMP_MAX_FILES || budget.bytes > TEMP_MAX_BYTES) { budget.over = true; return null; }
      out.files.push({ name: f.name, size: f.size || 0, mtime: f.mtime || 0, blob: f.file });
    }
    return out;
  }
  function storedTreeRoot(tree, rootName) {
    const mkDir = (t) => {
      const d = { name: t.name || rootName, isDirectory: true, isFile: false, children: new Map() };
      for (const f of t.files || []) d.children.set(f.name, { name: f.name, isDirectory: false, isFile: true, dir: d, fileData: f.blob || null, fileErr: f.error || '' });
      for (const sub of t.dirs || []) d.children.set(sub.name, mkDir(sub));
      return d;
    };
    const root = mkDir(Object.assign({ name: rootName }, tree || {}));
    const wrap = (d, fullPath) => {
      d.fullPath = fullPath;
      if (!d.isDirectory) {
        const data = d.fileData, err = d.fileErr;
        delete d.fileData; delete d.fileErr;
        d.file = (ok, bad) => { setTimeout(() => { if (data) ok(data); else bad(new Error(err || 'Could not read this file.')); }, 0); };
        return;
      }
      d.createReader = () => {
        let done = false;
        const list = Array.from(d.children.values()).sort((a, b) =>
          (a.isDirectory === b.isDirectory ? 0 : a.isDirectory ? -1 : 1) ||
          String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' }));
        return { readEntries(ok) { setTimeout(() => { if (done) ok([]); else { done = true; ok(list); } }, 0); } };
      };
      for (const ch of d.children.values()) wrap(ch, fullPath + '/' + ch.name);
    };
    countFolderTree(root);
    wrap(root, '/' + rootName);
    return root;
  }
  /* The File library's sources shown in the Explorer as folders, with the folder structure they were added with.
     They are links, not copies: nothing goes into Temp, and a file is read from its source only when it is opened.
     The Library shows the same files on its shelves, so every side of FileCraft holds the same items. */
  function libraryTreeRoot(rootName, files, open) {
    const root = { name: rootName, isDirectory: true, isFile: false, children: new Map() };
    for (const f of files) {
      const parts = String(f.rel || f.name).split('/').filter(Boolean);
      if (!parts.length) continue;
      let dir = root;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!dir.children.has(parts[i])) dir.children.set(parts[i], { name: parts[i], isDirectory: true, isFile: false, children: new Map() });
        dir = dir.children.get(parts[i]);
      }
      const leaf = parts[parts.length - 1];
      dir.children.set(leaf, { name: leaf, isDirectory: false, isFile: true, dir, lib: f });
    }
    const wrap = (d, fullPath) => {
      d.fullPath = fullPath;
      if (!d.isDirectory) {
        const f = d.lib;
        delete d.lib;
        d.file = (ok, bad) => {
          Promise.resolve(open(f.id, false)).then((blob) => {
            if (!blob) throw new Error('This file is not reachable now. Open its source in the File library to allow it.');
            ok(blob instanceof File ? blob : new File([blob], f.name, { type: blob.type || '', lastModified: f.mtime || Date.now() }));
          }).catch((e) => { if (bad) bad(e); });
        };
        return;
      }
      d.createReader = () => {
        let done = false;
        const list = Array.from(d.children.values()).sort((a, b) =>
          (a.isDirectory === b.isDirectory ? 0 : a.isDirectory ? -1 : 1) ||
          String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' }));
        return { readEntries(ok) { setTimeout(() => { if (done) ok([]); else { done = true; ok(list); } }, 0); } };
      };
      for (const ch of d.children.values()) wrap(ch, fullPath + '/' + ch.name);
    };
    countFolderTree(root);
    wrap(root, '/' + rootName);
    return root;
  }
  let libraryRootsBusy = null;
  function restoreLibraryRoots() {
    if (libraryRootsBusy) return libraryRootsBusy;
    libraryRootsBusy = (async () => {
      const B = window.FileCraftBrowser;
      if (!B || typeof B.libraryFiles !== 'function' || typeof B.api !== 'function') return;
      let dbs = [];
      try { dbs = ((await B.api('/api/databases')) || {}).databases || []; } catch (e) { return; }
      const present = new Set();
      let changed = false;
      for (const db of dbs) {
        let lib;
        try { lib = await B.libraryFiles(db.slug); } catch (e) { continue; }
        const groups = new Map();
        for (const f of lib.files || []) {
          const i = f.path.indexOf('/');
          const top = i < 0 ? 'Files' : f.path.slice(0, i);
          if (!groups.has(top)) groups.set(top, []);
          groups.get(top).push({ id: f.id, name: f.name, size: f.size, mtime: f.mtime, rel: i < 0 ? f.path : f.path.slice(i + 1) });
        }
        for (const [top, files] of groups) {
          const linkKey = db.slug + '|' + top;
          present.add(linkKey);
          const old = state.entries.find((e) => e.linkKey === linkKey);
          if (old && old.linkCount === files.length) continue;
          const root = libraryTreeRoot(top, files, lib.open);
          const node = makeFolderNode(top, '', top, root, null, 0);
          const size = files.reduce((t, f) => t + (f.size || 0), 0);
          const entry = { id: ++state.seq, type: 'folder', name: top, node, openPath: '', file: null, size, mtime: Date.now(), verdict: null, hashes: null, facts: [], zip: null, zipError: null, error: null, docPromise: null,
            linkKey, linkCount: files.length, tempSkip: true, fullPath: 'File library: ' + db.name + ' / ' + top, savedIn: [{ slug: db.slug, name: db.name, libId: 0 }] };
          if (old) state.entries.splice(state.entries.indexOf(old), 1, entry); else state.entries.push(entry);
          changed = true;
        }
      }
      for (let i = state.entries.length - 1; i >= 0; i--) {
        const e = state.entries[i];
        if (e.linkKey && !present.has(e.linkKey)) { state.entries.splice(i, 1); if (state.active === e.id) state.active = null; changed = true; }
      }
      if (!changed) return;
      if (!activeEntry() && state.entries.length) state.active = state.entries[0].id;
      render();
      renderSidebar();   // render() leaves the tree alone when nothing is left in it
      refreshDbBar();
    })().finally(() => { libraryRootsBusy = null; });
    return libraryRootsBusy;
  }
  /* The Explorer shows the saved tree as soon as the file scan is saved (phase 'listed'), not only at the very end;
     a tab-only copy of the same folder then goes. */
  function swapToSaved() {
    let changed = false;
    for (let i = state.entries.length - 1; i >= 0; i--) {
      const e = state.entries[i];
      if (e.linkKey || !e.indexed || !state.entries.some((x) => x.linkKey && x.name === e.name)) continue;
      state.entries.splice(i, 1);
      if (state.active === e.id) state.active = (state.entries.find((x) => x.linkKey && x.name === e.name) || {}).id || null;
      if (e.tempKey && window.FileCraftCatalog && window.FileCraftCatalog.tempDelete) Promise.resolve(window.FileCraftCatalog.tempDelete(e.tempKey)).catch(() => {});
      e.tempRemoved = true; changed = true;
    }
    if (changed) { render(); updateTempNote(); }
  }
  window.addEventListener('fc-scan-progress', (e) => { const ph = e.detail && e.detail.phase; if (ph === 'done' || ph === 'listed') setTimeout(() => restoreLibraryRoots().then(swapToSaved), 300); });
  window.FileCraftExplorer = Object.assign(window.FileCraftExplorer || {}, { refreshLinks: restoreLibraryRoots, links: () => state.entries.filter((e) => e.linkKey).map((e) => ({ key: e.linkKey, name: e.name, files: e.linkCount })) });

  async function restoreCaseStore() {
    const cat = window.FileCraftCatalog;
    if (!cat || typeof cat.tempList !== 'function') return;
    let list = [];
    try { list = await cat.tempList(); } catch (e) { return; }
    if (!Array.isArray(list) || !list.length) return;
    list.sort((a, b) => (a.seq || 0) - (b.seq || 0));
    let added = 0, bigSkipped = 0;
    for (const rec of list) {
      if (!rec || !rec.name) continue;
      let entry = null;
      try {
        if (rec.kind === 'folder') {
          const root = storedTreeRoot(rec.tree || {}, rec.name);
          const node = makeFolderNode(rec.name, '', rec.name, root, null, 0);
          entry = { id: ++state.seq, type: 'folder', name: rec.name, node, openPath: '', file: null, size: rec.size || 0, mtime: rec.mtime || Date.now(), verdict: null, hashes: null, facts: [], zip: null, zipError: null, error: null, docPromise: null };
        } else {
          const blob = rec.blob || null;
          if (rec.big && !blob) { bigSkipped++; continue; }
          const file = new File([blob || new Blob([])], rec.name, { type: (blob && blob.type) || '', lastModified: rec.mtime || Date.now() });
          entry = await analyzeFile(file, rec.name);
          entry.size = Number(rec.size) || entry.size;
          entry.mtime = rec.mtime || entry.mtime;
        }
      } catch (e) { continue; }
      entry.tempKey = rec.key;
      entry.fullPath = rec.fullPath || '';
      if (Array.isArray(rec.savedIn)) entry.savedIn = cleanSavedRecs(rec.savedIn);
      else if (rec.savedTo || rec.savedSlug) entry.savedIn = [{ slug: rec.savedSlug || '', name: rec.savedTo || rec.savedSlug || '', libId: 0 }];
      else entry.savedIn = [];
      syncLegacySaved(entry);
      if (Array.isArray(rec.savedPaths) && rec.savedPaths.length) {
        entry.savedPaths = new Map();
        for (const pair of rec.savedPaths) { const list = mapSavedList(pair && pair[1]); if (pair && pair[0] != null && list.length) entry.savedPaths.set(pair[0], list); }
      }
      if (Array.isArray(rec.savedFiles) && rec.savedFiles.length) {
        entry.savedFiles = new Map();
        for (const pair of rec.savedFiles) { const list = mapSavedList(pair && pair[1]); if (pair && pair[0] != null && list.length) entry.savedFiles.set(pair[0], list); }
      }
      state.entries.push(entry);
      added++;
    }
    if (bigSkipped) toast('A file larger than ' + Hash.size(BIG_FILE_BYTES) + ' is not kept in Temp. Open it again from the File library.');
    if (!added) return;
    if (!activeEntry()) {
      state.active = state.entries[0].id;
      const first = activeEntry();
      if (first && first.type !== 'folder') state.tab = defaultTabFor(first);
    }
    render();
    refreshDbBar();
  }
  function revertSavedFromDb(name, slug) {
    let any = false;
    const gone = (r) => (slug && r.slug === slug) || (name && r.name === name);
    for (const e of state.entries) {
      if (!e || e.hidden) continue;
      let changed = false;
      const list = savedList(e);
      const keep = list.filter((r) => !gone(r));
      if (keep.length !== list.length) { e.savedIn = keep; syncLegacySaved(e); changed = true; }
      if (e.savedPaths && e.savedPaths.size) {
        for (const [rel, val] of Array.from(e.savedPaths)) {
          const cur = mapSavedList(val), kept = cur.filter((r) => !gone(r));
          if (kept.length !== cur.length) { if (kept.length) e.savedPaths.set(rel, kept); else e.savedPaths.delete(rel); changed = true; }
        }
      }
      if (e.savedFiles && e.savedFiles.size) {
        for (const [rel, val] of Array.from(e.savedFiles)) {
          const cur = mapSavedList(val), kept = cur.filter((r) => !gone(r));
          if (kept.length !== cur.length) { if (kept.length) e.savedFiles.set(rel, kept); else e.savedFiles.delete(rel); changed = true; }
        }
      }
      if (changed) { any = true; persistEntry(e); }
    }
    return any;
  }
  function selectForCtx(key, add) {
    if (!key) return;
    if (add) { if (state.sel.has(key)) state.sel.delete(key); else state.sel.add(key); state.selAnchor = key; }
    else if (!state.sel.has(key)) { state.sel.clear(); state.sel.add(key); state.selAnchor = key; }
  }
  function treeClickSelect(btn, ev) {
    const key = rowKeyOf(btn);
    if (!key) return;
    state.pendingFocus = key;
    if (ev && (ev.ctrlKey || ev.metaKey || ev.shiftKey)) {
      /* Click one row, then Ctrl+click (or Shift+click) another row: check every row from the first to the second. */
      treeRangeSelect(key);
    } else {
      state.sel.clear(); state.sel.add(key); state.selAnchor = key;
    }
  }
  /* Case files checkboxes: a checkbox checks one item or unchecks it to leave it out. */
  function treeToggleCheck(key) {
    if (!key) return;
    if (state.sel.has(key)) state.sel.delete(key); else state.sel.add(key);
    state.selAnchor = key;
  }
  function treeRangeSelect(key) {
    const a = state.selAnchor ? state.flatKeys.indexOf(state.selAnchor) : -1;
    const b = state.flatKeys.indexOf(key);
    if (a >= 0 && b >= 0) {
      state.sel.clear();
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) state.sel.add(state.flatKeys[i]);
    } else { state.sel.clear(); state.sel.add(key); state.selAnchor = key; }
  }
  function treeSelectAll(on) {
    if (!state.flatKeys.length) return;
    state.sel.clear();
    if (on) { for (const k of state.flatKeys) state.sel.add(k); state.selAnchor = state.flatKeys[0]; }
    else state.selAnchor = '';
    renderSidebar();
  }
  function selBoxHTML(key, name, sel) {
    return '<input class="fc-selbox" type="checkbox" data-action="tree-check" data-key="' + esc(key) + '"' + (sel ? ' checked' : '') + ' title="Check to include in Add to archive. Uncheck to leave it out." aria-label="Select ' + esc(name) + '">';
  }
  function updateSelBar() {
    const bar = $('fc-selbar');
    if (!bar) return;
    const total = state.flatKeys.length;
    const n = state.flatKeys.filter((k) => state.sel.has(k)).length;
    bar.hidden = !total;
    const all = $('fc-sel-all');
    if (all) { all.checked = total > 0 && n === total; all.indeterminate = n > 0 && n < total; all.disabled = !total || Boolean(state.archiving); }
    const cnt = $('fc-sel-count');
    if (cnt) cnt.textContent = n ? n + ' of ' + total + ' checked' : 'None checked';
    const arch = $('fc-archive-btn');
    if (arch) { arch.disabled = !n || Boolean(state.archiving); arch.textContent = state.archiving ? 'Making archive…' : 'Add to archive'; }
  }
  function focusTreeKey(key) {
    const listEl = $('fc-list');
    if (!listEl || !key) return;
    const b = Array.from(listEl.querySelectorAll('.fc-item-main')).find((x) => x.dataset.key === key);
    if (b) { try { b.focus(); } catch (e) { /* ignore */ } }
  }
  /* ---------- Add to archive: put the checked items into a new ZIP in Case files ---------- */
  function archiveSizeOk(name, size, plan) {
    if (size > Zip.MAX_ENTRY) { plan.error = '"' + name + '" is ' + Hash.size(size) + '. A ZIP archive here can hold files up to ' + Hash.size(Zip.MAX_ENTRY) + '.'; return false; }
    if (plan.total + size > Zip.MAX_TOTAL) { plan.error = 'The checked items are larger than ' + Hash.size(Zip.MAX_TOTAL) + '. A ZIP archive here can hold ' + Hash.size(Zip.MAX_TOTAL) + ' in total.'; return false; }
    plan.total += size;
    return true;
  }
  async function archiveAddFolder(node, prefix, plan) {
    if (!node) return;
    if (!node.loaded) await loadFolderNode(node);
    for (const d of node.dirs || []) await archiveAddFolder(d, prefix + d.name + '/', plan);
    for (const f of node.files || []) {
      const rel = prefix + f.name;
      if (plan.names.has(rel)) continue;
      if (!f.file) { plan.skipped++; continue; }
      const size = Number(f.size) || f.file.size || 0;
      if (!archiveSizeOk(rel, size, plan)) return;
      plan.names.add(rel);
      plan.queue.push({ name: rel, file: f.file });
    }
  }
  function nextArchiveName() {
    const used = new Set(state.entries.filter((e) => !e.hidden).map((e) => String(e.name || '').toLowerCase()));
    let name = 'FileCraft-archive.zip';
    for (let i = 2; used.has(name.toLowerCase()); i++) name = 'FileCraft-archive-' + i + '.zip';
    return name;
  }
  async function addSelectionToArchive() {
    if (state.archiving) return;
    const keys = state.flatKeys.filter((k) => state.sel.has(k));
    const items = resolveTreeItems(keys);
    if (!items.length) { toast('Check at least one case file for Add to archive.'); return; }
    if (!Zip || typeof Zip.make !== 'function') { toast('The ZIP tools are not loaded. Reload the page and try again.'); return; }
    state.archiving = true; updateSelBar();
    try {
      await new Promise((r) => setTimeout(r, 0));
      const plan = { names: new Set(), queue: [], skipped: 0, total: 0, error: '' };
      for (const it of items) {
        if (it.kind === 'root' && it.entry.type === 'folder') {
          await archiveAddFolder(it.entry.node, it.entry.name + '/', plan);
        } else if (it.kind === 'root') {
          const e = it.entry;
          const rel = String(e.name || 'file');
          if (plan.names.has(rel)) continue;
          if (!e.bytes) {
            /* Large files: FileCraft keeps only the first part. Check the ZIP size limit first. */
            if ((Number(e.size) || 0) > Zip.MAX_ENTRY) archiveSizeOk(rel, Number(e.size) || 0, plan);
            else plan.skipped++;
            if (plan.error) break;
            continue;
          }
          if (!archiveSizeOk(rel, e.bytes.length, plan)) break;
          plan.names.add(rel);
          plan.queue.push({ name: rel, data: e.bytes });
        } else if (it.kind === 'folder') {
          const prefix = it.entry.name + '/' + (it.node.relPath ? it.node.relPath + '/' : '');
          await archiveAddFolder(it.node, prefix, plan);
        } else if (it.kind === 'file') {
          const f = it.fileRec;
          const rel = it.entry.name + '/' + (it.node.relPath ? it.node.relPath + '/' : '') + f.name;
          if (plan.names.has(rel)) continue;
          if (!f.file) { plan.skipped++; continue; }
          const size = Number(f.size) || f.file.size || 0;
          if (!archiveSizeOk(rel, size, plan)) break;
          plan.names.add(rel);
          plan.queue.push({ name: rel, file: f.file });
        }
        if (plan.error) break;
      }
      if (plan.error) { toast('Cannot add to archive: ' + plan.error); return; }
      if (!plan.queue.length) { toast('Nothing to add to the archive: the checked items have no files FileCraft can read.'); return; }
      const files = [];
      for (const q of plan.queue) {
        const bytes = q.data || new Uint8Array(await q.file.arrayBuffer());
        if (bytes.length > Zip.MAX_ENTRY) { toast('Cannot add to archive: "' + q.name + '" is ' + Hash.size(bytes.length) + '. A ZIP archive here can hold files up to ' + Hash.size(Zip.MAX_ENTRY) + '.'); return; }
        files.push({ name: q.name, data: bytes });
      }
      const zipped = await Zip.make(files, { deflate: true });
      const name = nextArchiveName();
      const file = new File([zipped], name, { type: 'application/zip', lastModified: Date.now() });
      download(name, zipped, 'application/zip');
      const entry = await analyzeFile(file, name);
      state.entries.push(entry);
      persistEntry(entry);
      state.home = false;
      state.sel.clear(); state.selAnchor = '';
      state.active = entry.id;
      state.tab = defaultTabFor(entry);
      render();
      const listEl = $('fc-list');
      if (listEl) listEl.scrollTop = listEl.scrollHeight;
      toast('Added "' + name + '" to Case files: ' + files.length + ' file' + (files.length === 1 ? '' : 's') + ', ' + Hash.size(zipped.length) + '. Saved to Downloads.' + (plan.skipped ? ' ' + plan.skipped + ' item' + (plan.skipped === 1 ? ' was' : 's were') + ' left out (too large or could not be read).' : ''));
    } catch (e) {
      toast('Could not add to the archive: ' + ((e && e.message) || e));
    } finally {
      state.archiving = false; updateSelBar();
    }
  }
  function resolveTreeItems(keys) {
    const out = [];
    for (const key of keys || []) {
      const parts = String(key).split('|');
      const kind = parts[0];
      if (kind === 'r') {
        const id = Number(parts[1]);
        const e = state.entries.find((x) => x.id === id && !x.hidden);
        if (e) out.push({ kind: 'root', key, entry: e });
      } else if (kind === 'f') {
        const id = Number(parts[1]);
        const rel = decodeURIComponent(parts[2] || '');
        const e = state.entries.find((x) => x.id === id && x.type === 'folder');
        if (!e) continue;
        if (!rel) out.push({ kind: 'root', key: keyFolder(id, ''), entry: e });
        else {
          const node = findFolderNode(e.node, rel);
          if (node) out.push({ kind: 'folder', key, entry: e, node });
        }
      } else if (kind === 'x') {
        const id = Number(parts[1]);
        const rel = decodeURIComponent(parts[2] || '');
        const index = Number(parts[3]);
        const e = state.entries.find((x) => x.id === id && x.type === 'folder');
        if (!e) continue;
        const node = findFolderNode(e.node, rel);
        const fileRec = node && node.files ? node.files[index] : null;
        if (fileRec) out.push({ kind: 'file', key, entry: e, node, fileRec, index });
      }
    }
    return out;
  }
  function hideTreeCtx() {
    const el = $('fc-ctx');
    const hadFocus = !!(el && !el.hidden && el.contains(document.activeElement));
    if (el) { el.hidden = true; el.innerHTML = ''; }
    state.ctx = null;
    if (hadFocus && state.selAnchor) focusTreeKey(state.selAnchor);
  }
  function renderTreeCtx(el, x, y, html) {
    el.innerHTML = html;
    el.hidden = false;
    el.style.left = '0px';
    el.style.top = '0px';
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    el.style.left = Math.max(8, Math.min(x, vw - rect.width - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(y, vh - rect.height - 8)) + 'px';
    try { const fb = el.querySelector('button'); if (fb) fb.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  function ctxItemLabel(it) {
    if (it.kind === 'root') return it.entry.type === 'folder' ? it.entry.name + ' (folder)' : it.entry.name;
    if (it.kind === 'folder') return it.node.name + ' (folder)';
    return it.fileRec.name;
  }
  function ctxSavedDbs(items) {
    const out = [];
    for (const it of items || []) {
      for (const r of itemSavedRecs(it)) {
        if (!r.name) continue;
        if (!out.some((d) => (r.slug && d.slug === r.slug) || d.name === r.name)) out.push({ slug: r.slug || '', name: r.name });
      }
    }
    return out;
  }
  function treeCtxHTML(items, dbs, dbErr) {
    const label = items.length === 1 ? ctxItemLabel(items[0]) : items.length + ' selected items';
    const cur = dbs && dbs.current ? dbs.current : null;
    const named = ((dbs && dbs.databases) || []).filter((d) => !d.temp);
    const curNamed = cur && cur.slug && !cur.temp ? cur : null;
    const tempName = tempDbLabel();
    const inDbs = ctxSavedDbs(items);
    let html = '<div class="fc-lib-ctx-head">' + esc(label) + '</div>';
    html += '<div class="fc-lib-ctx-sub">Put into database' + (curNamed ? ' · in use: "' + esc(curNamed.name) + '"' : '') + '</div>';
    if (curNamed) {
      html += '<button type="button" role="menuitem" data-action="ctx-put" data-slug="' + esc(curNamed.slug) + '"><b>Put in "' + esc(curNamed.name) + '"</b> (active)</button>';
      for (const d of named) {
        if (d.slug === curNamed.slug) continue;
        html += '<button type="button" role="menuitem" data-action="ctx-put" data-slug="' + esc(d.slug) + '">Put in "' + esc(d.name) + '"</button>';
      }
    } else if (named.length) {
      for (const d of named) html += '<button type="button" role="menuitem" data-action="ctx-put" data-slug="' + esc(d.slug) + '"><b>Put in "' + esc(d.name) + '"</b></button>';
    } else {
      html += '<div class="fc-ctx-note">' + esc(dbErr || 'No named database yet. Make one below.') + '</div>';
    }
    html += '<button type="button" role="menuitem" data-action="ctx-new-put">New database and put here…</button>';
    html += '<div class="fc-lib-ctx-sub">Library</div>';
    const shelves = window.FileCraftLibrary.shelvesFor(items);
    html += '<div class="fc-ctx-shelves" role="group" aria-label="Add to Library as">' + shelves.map((s) => '<button type="button" role="menuitem" data-action="ctx-library" data-shelf="' + s.id + '">' + esc(s.label) + '</button>').join('') + '</div>';
    html += '<button type="button" role="menuitem" data-action="ctx-library">' + (shelves.length ? 'Add with options…' : 'Add to Library…') + '</button>';
    html += '<div class="fc-lib-ctx-sub">Archive</div>';
    html += '<button type="button" role="menuitem" data-action="ctx-archive">Add checked items to an archive (ZIP)</button>';
    if (inDbs.length) {
      html += '<div class="fc-lib-ctx-sub">In databases · remove one stored copy</div>';
      for (const d of inDbs) html += '<button type="button" role="menuitem" data-action="ctx-unput" data-slug="' + esc(d.slug) + '" data-name="' + esc(d.name) + '">Remove from "' + esc(d.name) + '"</button>';
    }
    html += '<div class="fc-lib-ctx-sub">Temp · kept in this browser</div>';
    html += '<div class="fc-ctx-note">' + esc(tempName) + '. Temp items stay when you close and open this site.</div>';
    html += '<div class="fc-lib-ctx-sub">Selection</div>';
    if (items.some((it) => it.kind === 'root')) html += '<button type="button" role="menuitem" data-action="ctx-remove">Remove from case files</button>';
    if (items.some((it) => it.kind === 'root') || inDbs.length) html += '<button type="button" role="menuitem" data-action="ctx-delete-everywhere">Delete everywhere' + (items.length > 1 ? ' (' + items.length + ' items)' : '') + '</button>';
    html += '<button type="button" role="menuitem" data-action="ctx-clear-sel">Clear selection</button>';
    return html;
  }
  /* ---------- confirm dialogs: Empty database and Empty temp ---------- */
  function openDialog(cfg) {
    const m = $('fc-dialog');
    if (!m) return;
    state.dialog = cfg || null;
    const box = m.querySelector('.fc-dialog-box');
    if (box) box.classList.toggle('fc-wide', !!cfg.wide);
    const title = $('fc-dialog-title'), sub = $('fc-dialog-sub'), body = $('fc-dialog-body'), msg = $('fc-dialog-msg'), acts = $('fc-dialog-acts');
    if (title) title.textContent = cfg.title || '';
    if (sub) { sub.textContent = cfg.sub || ''; sub.hidden = !cfg.sub; }
    if (body) body.innerHTML = cfg.html || '';
    if (msg) { msg.textContent = cfg.msg || ''; msg.hidden = !cfg.msg; }
    if (acts) {
      acts.innerHTML = '';
      (cfg.buttons || []).forEach((b, i) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' fc-danger' : '');
        el.dataset.dialogAct = String(i);
        el.textContent = b.label;
        acts.appendChild(el);
      });
    }
    m.hidden = false;
    hydrateCovers(m);
    setTimeout(() => {
      if (state.dialog !== cfg) return;
      const first = acts && (acts.querySelector('button:not(.fc-danger)') || acts.querySelector('button'));
      if (first) { try { first.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }, 20);
  }
  function closeDialog() {
    const m = $('fc-dialog');
    if (m) m.hidden = true;
    if (state.tagEditor && state.dialog && (state.dialog === state.tagEditor.cfg || state.dialog === state.tagEditor.saveCfg || state.dialog === state.tagEditor.undoCfg || state.dialog === state.tagEditor.dupsCfg || state.dialog === state.tagEditor.checkCfg || state.dialog === state.tagEditor.releaseCfg || state.dialog === state.tagEditor.scanCfg)) state.tagEditor = null;
    if (state.albumCoverCfg && state.dialog === state.albumCoverCfg) { state.albumCover = null; state.albumCoverCfg = null; }
    if (state.albumPick && state.dialog === state.albumPick.cfg) state.albumPick = null;
    if (state.discogsDetails && state.dialog === state.discogsDetails.cfg) state.discogsDetails = null;
    if (state.mbDetails && state.dialog === state.mbDetails.cfg) state.mbDetails = null;
    if (state.albumMove && state.dialog === state.albumMove.cfg) state.albumMove = null;
    if (state.layoutNames && state.dialog === state.layoutNames.cfg) state.layoutNames = null;
    state.dialog = null;
  }
  /* Backdrop and Escape: when release details came from the picker, go back to the picker and keep its state. */
  function dialogBackdropClose() {
    const d = state.discogsDetails || state.mbDetails;
    if (d && d.fromPick && state.albumPick && state.dialog === d.cfg) { albumDetailsBack(); return; }
    closeDialog();
  }
  async function openEmptyDbDialog(slug, name) {
    const cat = window.FileCraftCatalog;
    if (!cat || typeof cat.emptyDatabase !== 'function') { toast('The File library is not available.'); return; }
    let info = null;
    try {
      const dbs = await cat.listDatabases();
      info = ((dbs && dbs.databases) || []).find((d) => d.slug === slug) || null;
    } catch (e) { info = null; }
    const cfg = { title: 'Empty "' + name + '"?', sub: 'The database stays. Its sources and files are removed.', html: '', msg: '', buttons: [] };
    const fill = () => {
      const bits = [];
      if (info && info.sources != null) {
        const nf = Number(info.files) || 0;
        bits.push('"' + name + '" holds ' + info.sources + ' source' + (info.sources === 1 ? '' : 's') + ', ' + nf + ' file' + (nf === 1 ? '' : 's') + ' and ' + Hash.size(Number(info.bytes) || 0) + '.');
      } else {
        bits.push('"' + name + '" keeps its name and stays in the database list.');
      }
      bits.push('Empty removes its sources and files from the database. Folders and database files on disk do not change.');
      cfg.html = '<p>' + bits.map(esc).join(' ') + '</p>';
      cfg.buttons = [
        { label: 'Cancel', act: closeDialog },
        { label: 'Save a copy first', act: saveCopy },
        { label: 'Empty "' + name + '"', danger: true, primary: true, act: () => doEmpty() },
      ];
      openDialog(cfg);
    };
    const saveCopy = () => {
      (async () => {
        try {
          const out = await cat.exportDatabaseCopy(slug, name);
          download(out.filename, out.text, out.type);
          cfg.msg = 'Saved the copy ' + out.filename + ' to your Downloads folder. Press Empty to continue, or Cancel.';
          fill();
        } catch (e) { cfg.msg = 'Could not save a copy: ' + ((e && e.message) || e); fill(); }
      })();
    };
    const doEmpty = () => {
      closeDialog();
      (async () => {
        try {
          await cat.emptyDatabase(slug, name);
          await refreshDbBar();
          renderSidebar();
          const cur = activeEntry();
          if (cur && cur.type === 'folder') renderMain();
          toast('Emptied database "' + name + '". The database stays.');
        } catch (e) { toast('Could not empty the database: ' + ((e && e.message) || e)); }
      })();
    };
    fill();
  }
  async function openEmptyTempDialog() {
    const cat = window.FileCraftCatalog;
    if (!cat || (typeof cat.tempDelete !== 'function' && typeof cat.tempClear !== 'function')) { toast('Temp storage is not available in this browser.'); return; }
    let dbs = null;
    try { dbs = await cat.listDatabases({ fresh: true }); } catch (e) { try { dbs = await cat.listDatabases(); } catch (e2) { dbs = null; } }
    const tempName = tempDbLabel();
    const tempDb = ((dbs && dbs.databases) || []).find((d) => d.temp) || null;
    const named = ((dbs && dbs.databases) || []).filter((d) => !d.temp);
    const cur = state.lib || {};
    /* Release Temp when it is the database in use or the primary (Master DB): switch to a named database after emptying. */
    const releaseNeeded = Boolean(tempDb && (cur.slug === tempDb.slug || cur.temp || tempDb.isDefault));
    const cfg = { title: 'Empty temp?', sub: 'Temp holds case files and folder sources kept in this browser that are not in a named database.', html: '', msg: '', buttons: [] };
    let target = null;
    const dbCounts = () => {
      const src = tempDb ? (Number(tempDb.sources) || 0) : 0;
      const files = tempDb ? (Number(tempDb.files) || 0) : 0;
      const bytes = tempDb ? (Number(tempDb.bytes) || 0) : 0;
      return { src: src, files: files, bytes: bytes, any: src > 0 || files > 0 || bytes > 0 };
    };
    const refreshTempDb = async () => {
      try {
        const fresh = await cat.listDatabases({ fresh: true });
        const t = ((fresh && fresh.databases) || []).find((d) => d.temp);
        if (t) { tempDb.sources = t.sources; tempDb.files = t.files; tempDb.bytes = t.bytes; }
      } catch (e) { /* keep the known counts */ }
    };
    const fill = () => {
      const temps = tempEntries();
      const n = temps.length;
      const dc = dbCounts();
      target = named.find((d) => d.slug === cur.slug) || named[0] || null;
      const parts = [];
      if (!n && !dc.any) {
        parts.push('<p>There is nothing to empty in Temp. All case files and folder sources are in a named database.</p>');
      } else {
        if (n) {
          parts.push('<p><b>' + n + ' temp item' + (n === 1 ? '' : 's') + '</b> ' + (n === 1 ? 'is' : 'are') + ' kept in this browser only (' + esc(tempName) + ') and ' + (n === 1 ? 'is' : 'are') + ' not in a named database.</p>');
        }
        if (dc.any) {
          parts.push('<p>The Temp store also holds <b>' + dc.src.toLocaleString('en-US') + ' folder source' + (dc.src === 1 ? '' : 's') + '</b> (' + dc.files.toLocaleString('en-US') + ' file' + (dc.files === 1 ? '' : 's') + ', ' + Hash.size(dc.bytes) + ').</p>');
        }
        parts.push('<p>Empty temp removes the temp items and the Temp folder sources from this browser. Files and folders on disk do not change. ' +
          (n && target ? 'To keep ' + (n === 1 ? 'a temp item' : 'the temp items') + ', put ' + (n === 1 ? 'it' : 'them') + ' in "' + esc(target.name) + '" first.' : '') + '</p>');
      }
      if (releaseNeeded && (n || dc.any)) {
        if (named.length) {
          const prefer = named.find((d) => d.isDefault) || named.find((d) => (Number(d.sources) || 0) + (Number(d.files) || 0) > 0) || named[0];
          parts.push('<p>Temp is the database in use. After emptying, FileCraft releases Temp: it uses <select id="fc-empty-temp-use" aria-label="Database to use after emptying">' +
            named.map((d) => '<option value="' + esc(d.slug) + '"' + (d.slug === prefer.slug ? ' selected' : '') + '>' + esc(d.name) + '</option>').join('') +
            '</select> and makes it the primary (Master DB). New folders then go there, not to Temp.</p>');
        } else {
          parts.push('<p>Temp is the database in use. After emptying, FileCraft releases Temp: it makes a database and uses it, so new folders do not go into Temp. Name: <input id="fc-empty-temp-new" type="text" maxlength="60" value="My files" aria-label="Name for the new database" autocomplete="off"></p>');
        }
      }
      cfg.html = parts.join('');
      const btns = [{ label: 'Cancel', act: closeDialog }];
      if (n && target) btns.push({ label: 'Put all in "' + target.name + '" first', act: () => putAll() });
      if (n || dc.any) btns.push({ label: 'Empty temp', danger: true, primary: true, act: () => doEmpty() });
      cfg.buttons = btns;
      openDialog(cfg);
    };
    const putAll = () => {
      (async () => {
        const temps = tempEntries();
        if (!temps.length || !target) { fill(); return; }
        cfg.msg = 'Putting temp items in "' + target.name + '"…';
        openDialog(cfg);
        const keys = temps.map((e) => (e.type === 'folder' ? keyFolder(e.id, '') : keyRoot(e.id)));
        const ok = await putTreeItemsInDb(resolveTreeItems(keys), { slug: target.slug, name: target.name });
        cfg.msg = ok ? 'Temp items are now in "' + target.name + '". They stay in Case files with a green badge.' : 'Could not put all temp items in "' + target.name + '".';
        fill();
      })();
    };
    const doEmpty = () => {
      const useSel = $('fc-empty-temp-use');
      const useSlug = useSel ? useSel.value : '';
      const newInp = $('fc-empty-temp-new');
      const newName = newInp ? newInp.value.trim() : '';
      const release = releaseNeeded && Boolean(tempDb);
      closeDialog();
      (async () => {
        const temps = tempEntries();
        const ids = temps.map((e) => e.id);
        const dc = dbCounts();
        const clearedSrc = dc.src, clearedFiles = dc.files;
        for (const id of ids) removeEntry(id);
        let dbErr = '';
        if (tempDb) {
          try { await cat.emptyDatabase(tempDb.slug, tempDb.name); dc.src = 0; dc.files = 0; dc.bytes = 0; } catch (e) { dbErr = (e && e.message) || String(e); /* temp items are already removed from the list */ }
        }
        if (dbErr) { await refreshDbBar(); renderSidebar(); toast('Could not empty the Temp store: ' + dbErr); return; }
        let released = '', relErr = '';
        if (release) {
          try {
            if (useSlug) {
              const out = await cat.switchDatabaseBySlug(useSlug, { makePrimary: true });
              released = (out && out.name) || useSlug;
            } else if (typeof cat.createDatabaseAndUse === 'function') {
              const nm = newName || 'My files';
              const made = await cat.createDatabaseAndUse(nm);
              if (made && made.slug) await cat.switchDatabaseBySlug(made.slug, { makePrimary: true });
              released = (made && made.name) || nm;
            }
            if (released && typeof cat.landContent === 'function') cat.landContent();
          } catch (e) { relErr = (e && e.message) || String(e); }
        }
        await refreshDbBar();
        renderSidebar();
        const bits = [];
        if (ids.length) bits.push(ids.length + ' item' + (ids.length === 1 ? '' : 's'));
        if (clearedSrc || clearedFiles) bits.push(clearedSrc + ' folder source' + (clearedSrc === 1 ? '' : 's') + ' (' + clearedFiles.toLocaleString('en-US') + ' file' + (clearedFiles === 1 ? '' : 's') + ')');
        let msg = 'Emptied temp' + (bits.length ? ': ' + bits.join(' and ') + ' removed.' : '.');
        if (release && tempDb) {
          if (released) msg += ' Temp is released: using "' + released + '" now.';
          else msg += ' Could not release Temp' + (relErr ? ': ' + relErr : '.');
        }
        toast(msg);
        window.dispatchEvent(new CustomEvent('fc-library-changed'));
      })();
    };
    fill();
  }
  async function showTreeCtx(x, y) {
    const el = $('fc-ctx');
    if (!el) return;
    const keys = state.flatKeys.filter((k) => state.sel.has(k));
    const useKeys = keys.length ? keys : Array.from(state.sel);
    const items = resolveTreeItems(useKeys);
    if (!items.length) {
      state.ctx = { kind: 'tree', items, dbs: null };
      renderTreeCtx(el, x, y, '<div class="fc-lib-ctx-head">Case files</div><div class="fc-ctx-note">Right-click a case file to put it in a database. To switch or manage databases, open the library.</div><button type="button" role="menuitem" data-action="library"><b>Open library</b></button>');
      return;
    }
    let dbs = null, err = '';
    if (window.FileCraftCatalog && window.FileCraftCatalog.listDatabases) {
      try { dbs = await window.FileCraftCatalog.listDatabases(); } catch (e) { err = (e && e.message) || String(e); }
    } else err = 'The File library is not available.';
    state.ctx = { kind: 'tree', items, dbs };
    renderTreeCtx(el, x, y, treeCtxHTML(items, dbs, err));
  }
  function finishSidebar() {
    pruneSel();
    renderDbBar();
    updateSelBar();
    updateSideSum();
    const sbKey = state.pendingSelFocus;
    state.pendingSelFocus = '';
    if (sbKey) {
      const sb = Array.from(document.querySelectorAll('#fc-list .fc-selbox')).find((x) => x.dataset.key === sbKey);
      if (sb) { try { sb.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }
    const key = state.pendingFocus;
    state.pendingFocus = '';
    if (!key) return;
    const listEl = $('fc-list');
    const b = listEl && Array.from(listEl.querySelectorAll('.fc-item-main')).find((x) => x.dataset.key === key);
    if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }
  function pruneSel() {
    const keep = new Set(state.flatKeys);
    for (const k of Array.from(state.sel)) if (!keep.has(k)) state.sel.delete(k);
    if (state.selAnchor && !keep.has(state.selAnchor)) state.selAnchor = '';
    document.querySelectorAll('#fc-panel .fc-fold-row[data-key]').forEach((row) => { row.classList.toggle('sel', state.sel.has(row.dataset.key)); });
  }
  /* Sidebar summary: item count, total size, and how many items are not in a database or have a copy in each database. */
  function rootBytes(e) {
    if (!e) return 0;
    if (e.type === 'folder') { const b = nodeBytes(e.node); return b > 0 ? b : (Number(e.size) || 0); }
    return Number(e.size) || 0;
  }
  function updateSideSum() {
    const el = $('fc-side-sum');
    if (!el) return;
    const roots = state.entries.filter((e) => !e.hidden);
    if (!roots.length) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    let bytes = 0, notInDb = 0;
    const byDb = new Map();
    for (const e of roots) {
      bytes += rootBytes(e);
      const list = savedList(e);
      if (!list.length) notInDb++;
      else for (const r of list) { const k = r.name || r.slug || 'database'; byDb.set(k, (byDb.get(k) || 0) + 1); }
    }
    const bits = [roots.length + ' item' + (roots.length === 1 ? '' : 's'), Hash.size(bytes)];
    if (notInDb) bits.push('Not in a database: ' + notInDb);
    for (const [name, n] of byDb) bits.push('In "' + name + '": ' + n);
    el.textContent = bits.join(' · ');
  }
  function updateTempNote() {
    const el = $('fc-temp-note');
    if (!el) return;
    const roots = state.entries.filter((e) => !e.hidden);
    if (!roots.length) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    const temps = tempEntries();
    const curName = (state.lib && state.lib.name) || '';
    /* A folder that is only in this tab (too big for Temp, or from before Build 133) is recorded in the database now. */
    const pending = temps.filter((e) => e.type === 'folder' && !e.indexed && !e.linkKey && !e.indexError);
    for (const e of pending) indexIntoDb(e);
    const failed = temps.find((e) => e.indexError);
    if (failed) {
      el.className = 'fc-temp-note';
      el.innerHTML = '<b>Could not record “' + esc(failed.name) + '” in the database:</b> ' + esc(failed.indexError) + ' ';
      const again = document.createElement('button'); again.type = 'button'; again.className = 'btn sm'; again.textContent = 'Try again';
      again.addEventListener('click', () => { failed.indexError = ''; indexIntoDb(failed); });
      el.append(again);
    } else if (temps.length && temps.every((e) => e.indexed)) {
      const step = temps.map((e) => e.indexStep).filter(Boolean)[0] || '';
      el.className = 'fc-temp-note';
      el.innerHTML = '<b>Recording ' + temps.length + ' folder' + (temps.length === 1 ? '' : 's') + ' in the database…</b> ' + (step ? esc(step) + ' ' : '') + 'Keep this tab open; when it is done the folder stays after a reload.';
    } else if (temps.length) {
      el.className = 'fc-temp-note';
      el.innerHTML = '<b>' + temps.length + ' item' + (temps.length === 1 ? '' : 's') + ' not in a database yet.</b> Kept in Temp (this browser), also when a database is in use. Right-click to put ' + (temps.length === 1 ? 'it' : 'them') + ' in' + (curName && !(state.lib && state.lib.temp) ? ' a database (in use: "' + esc(curName) + '")' : ' a named database') + '.';
    } else {
      el.className = 'fc-temp-note ok';
      el.innerHTML = '<b>All case files are in a database.</b> They are also kept in Temp (this browser).' + (curName ? ' In use: "' + esc(curName) + '".' : '');
    }
  }

  /* ---------- cover thumbnails: show the album cover on every track row and on the folder when a cover is present ----------
     A cover is the picture inside an audio file (ID3 APIC, FLAC PICTURE, MP4 covr, Ogg METADATA_BLOCK_PICTURE, WMA) or
     a folder image file (cover.jpg, folder.jpg, front.jpg, albumart.jpg and the same names as PNG/WebP/GIF). The cover
     bytes become a blob URL, cached per File (WeakMap), so each row shows its own cover and the folder shows its cover
     image file, or else the cover of its first audio file that has one. Only the first 20 audio files are scanned
     (FOLDER_COVER_SCAN) so a large folder does not read hundreds of files just to draw one thumbnail; the Scan more
     cover files button checks the next 20 (up to 300). Nothing is written to disk. */
  const coverFileCache = new WeakMap();
  const coverSlots = new Map();
  let coverSlotSeq = 0;
  function coverBlobUrl(bytes, mime) {
    try { return URL.createObjectURL(new Blob([bytes], { type: mime || 'image/jpeg' })); } catch (e) { return ''; }
  }
  function coverUrlForFile(file) {
    const Tw = window.FileCraftTagWrite;
    if (!file || !Tw || typeof file.arrayBuffer !== 'function') return Promise.resolve('');
    if (coverFileCache.has(file)) return coverFileCache.get(file);
    const p = (async () => {
      try {
        if (file.size && file.size > 64 * 1024 * 1024) return '';
        const buf = new Uint8Array(await file.arrayBuffer());
        const r = Tw.readCover(buf);
        if (r && r.ok && r.cover && r.cover.bytes && r.cover.bytes.length) {
          if (r.cover.bytes.length > 8 * 1024 * 1024) return '';
          return coverBlobUrl(r.cover.bytes, r.cover.mime);
        }
        /* Build 113: a folder image file (cover.jpg, folder.jpg, front.jpg ...) is a cover too. */
        if (file.size && file.size <= 8 * 1024 * 1024) {
          const info = Tw.imageInfo(buf, '');
          if (/^image\/(?:jpeg|png|gif|webp|bmp)$/.test(info.mime) && info.width > 0 && info.height > 0) return coverBlobUrl(buf, info.mime);
        }
      } catch (e) { return ''; }
      return '';
    })();
    coverFileCache.set(file, p);
    return p;
  }
  function coverUrlForRec(rec) { return rec && rec.file ? coverUrlForFile(rec.file) : Promise.resolve(''); }
  function clearCoverCache(rec) {
    if (rec && rec.file) coverFileCache.delete(rec.file);
    if (rec) { rec._coverChecked = false; rec._cover = null; }
  }
  const FOLDER_COVER_RE = /^(?:cover|folder|front|albumart|album|thumb|thumbnail)(?:\s*\(?\d*\)?)?\.(?:jpe?g|png|webp|gif|bmp)$/i;
  const FOLDER_COVER_SCAN = 20;
  const FOLDER_COVER_SCAN_MAX = 300;
  function folderCoverAudio(node) { return ((node && node.files) || []).filter((f) => f && f.file && ALBUM_EXTS.test(f.name)); }
  function folderCoverLimit(node) {
    const n = Number(node && node._folderCoverLimit) || FOLDER_COVER_SCAN;
    return Math.min(FOLDER_COVER_SCAN_MAX, Math.max(FOLDER_COVER_SCAN, n));
  }
  function folderCoverCanScanMore(node) {
    return folderCoverAudio(node).length > folderCoverLimit(node) && folderCoverLimit(node) < FOLDER_COVER_SCAN_MAX;
  }
  /* Build 113: folder cover thumbnails. A folder shows a strip of cover candidates: its folder image files and
     the embedded covers of its audio files (within folderCoverLimit). A click picks the folder cover for this folder
     in this browser (localStorage fc.folderCovers.v1, key = folder path). The candidates are cached in IndexedDB
     (covers store, key 'foldercovers|' + folder path, signature of the file list); a reload with the same signature
     uses the cache. Display only: no file is changed and no cover is written to disk. */
  const FOLDER_COVERS_KEY = 'fc.folderCovers.v1';
  let folderPickMapCache = null;
  const coverPickSlots = new Map();
  let coverPickSeq = 0;
  function folderCoverPickMap() {
    if (!folderPickMapCache) {
      try { const v = JSON.parse(localStorage.getItem(FOLDER_COVERS_KEY) || '{}'); folderPickMapCache = v && typeof v === 'object' ? v : {}; } catch (e) { folderPickMapCache = {}; }
    }
    return folderPickMapCache;
  }
  function saveFolderCoverPick(path, key) {
    const map = folderCoverPickMap();
    if (key) map[path] = key; else delete map[path];
    try { localStorage.setItem(FOLDER_COVERS_KEY, JSON.stringify(map)); } catch (e) { /* private window: the pick stays for this page only */ }
  }
  function coverStore() { return window.FileCraftLibStore || null; }
  function folderCoverCacheKey(node) { return 'foldercovers|' + String((node && node.path) || ''); }
  function resetFolderCovers(node) {
    if (!node) return;
    node._folderCoverP = null;
    node._folderCands = null;
    node._folderCoverCandsP = null;
    node._folderCoverActive = '';
    /* Free the old candidate URLs after the page has drawn the new pictures, so no image on screen loses its URL. */
    const old = Array.isArray(node._folderCoverUrls) ? node._folderCoverUrls : [];
    node._folderCoverUrls = [];
    if (old.length) setTimeout(() => { for (const u of old) { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } } }, 2000);
  }
  function clearFolderCoverCache(node) {
    resetFolderCovers(node);
    const store = coverStore();
    if (node && store) { try { store.del('covers', folderCoverCacheKey(node)); } catch (e) { /* ignore */ } }
  }
  /* Cover bytes of an audio file. A large file is read from the first 1 MB first; the whole file only when the
     cover is not in the head or the head read cut the picture off. */
  const COVER_HEAD = 1024 * 1024;
  async function coverBytesForFile(file) {
    const Tw = window.FileCraftTagWrite;
    if (!file || !Tw || typeof file.arrayBuffer !== 'function') return null;
    if (!file.size || file.size > 64 * 1024 * 1024) return null;
    try {
      if (file.size > COVER_HEAD && typeof file.slice === 'function') {
        const head = new Uint8Array(await file.slice(0, COVER_HEAD).arrayBuffer());
        const r = Tw.readCover(head);
        if (r && r.ok && r.cover && r.cover.bytes && r.cover.bytes.length && r.cover.bytes.length <= 8 * 1024 * 1024 && (!Covers || Covers.complete(r.cover.bytes, r.cover.mime))) return { bytes: r.cover.bytes, mime: r.cover.mime };
      }
      const buf = new Uint8Array(await file.arrayBuffer());
      const r = Tw.readCover(buf);
      if (r && r.ok && r.cover && r.cover.bytes && r.cover.bytes.length && r.cover.bytes.length <= 8 * 1024 * 1024) return { bytes: r.cover.bytes, mime: r.cover.mime };
    } catch (e) { /* no cover */ }
    return null;
  }
  /* Find the cover candidates of a loaded folder: folder image files first, then embedded audio covers. */
  async function scanFolderCoverCands(node) {
    const list = [], max = Covers ? Covers.CAND_MAX : 8, blobMax = Covers ? Covers.BLOB_MAX : 2 * 1024 * 1024;
    const add = (c) => (Covers ? Covers.add(list, c, max) : (list.length < max && !list.some((x) => x.key === c.key) ? (list.push(c), true) : false));
    for (const f of (node.files || [])) {
      if (!f || !f.file || !FOLDER_COVER_RE.test(f.name)) continue;
      const url = await coverUrlForFile(f.file);
      if (!url) continue;
      add({ key: 'file:' + f.name, label: f.name, kind: 'image', name: f.name, url: url, blob: (f.file.size || 0) <= blobMax ? f.file : null });
      if (list.length >= max) break;
    }
    for (const f of folderCoverAudio(node).slice(0, folderCoverLimit(node))) {
      if (list.length >= max) break;
      const cv = await coverBytesForFile(f.file);
      if (!cv) continue;
      const key = Covers ? Covers.byteKey(cv.bytes, cv.mime) : ('audio:' + f.name);
      add({ key: key, label: f.name, kind: 'audio', name: f.name, url: coverBlobUrl(cv.bytes, cv.mime), blob: cv.bytes.length <= blobMax ? new Blob([cv.bytes], { type: cv.mime }) : null });
    }
    return list;
  }
  function folderCoverActiveOf(node) {
    const list = (node && node._folderCands) || [];
    if (!list.length) return null;
    const picked = folderCoverPickMap()[node.path || ''] || '';
    return (Covers ? Covers.pick(list, picked) : (list.find((x) => x.key === picked) || list[0])) || null;
  }
  /* Resolve the folder cover candidates: from the browser cache when the file list signature matches, else a fresh scan
     (then saved to the cache). The candidate URLs stay on the node and are revoked on reset. */
  function loadFolderCoverCands(node) {
    if (node._folderCoverCandsP) return node._folderCoverCandsP;
    const p = (async () => {
      const sig = Covers ? Covers.digest(node.files || []) : '';
      const store = coverStore();
      let list = null, hit = false;
      if (sig && store && Covers) {
        try {
          const rec = await store.get('covers', folderCoverCacheKey(node));
          if (rec && rec.sig === sig && Array.isArray(rec.cands) && rec.cands.length) {
            list = rec.cands.map((x) => ({ key: x.key, label: x.label || x.name || 'cover', kind: x.kind || 'audio', name: x.name || '', url: '', blob: x.blob || null }));
            hit = true;
          }
        } catch (e) { list = null; hit = false; }
      }
      if (!list) list = await scanFolderCoverCands(node);
      if (!Array.isArray(node._folderCoverUrls)) node._folderCoverUrls = [];
      for (const x of list) {
        if (!x.url && x.blob) { try { x.url = URL.createObjectURL(x.blob); } catch (e) { x.url = ''; } }
        if (x.url) node._folderCoverUrls.push(x.url);
      }
      node._folderCands = list;
      if (!hit && sig && store && Covers) {
        const cands = [];
        for (const x of list) { if (cands.length >= Covers.CACHE_MAX) break; if (x.blob) cands.push({ key: x.key, label: x.label, kind: x.kind, name: x.name, blob: x.blob }); }
        if (cands.length) { try { await store.put('covers', folderCoverCacheKey(node), { sig: sig, cands: cands, at: Date.now() }); } catch (e) { /* cache is best effort */ } }
      }
      return list;
    })();
    node._folderCoverCandsP = p;
    /* No candidates yet (folder not loaded, or none): do not keep the empty answer, so the next render scans again. */
    p.then((list) => { if (!list.length && node._folderCoverCandsP === p) node._folderCoverCandsP = null; });
    p.catch(() => { if (node._folderCoverCandsP === p) node._folderCoverCandsP = null; });
    return p;
  }
  function folderCoverCandidates(entry, node) {
    if (!node) return Promise.resolve({ list: [], active: '', activeUrl: '' });
    return loadFolderCoverCands(node).catch(() => []).then((list) => {
      const act = folderCoverActiveOf(node);
      const active = act ? act.key : '';
      node._folderCoverActive = act && act.url ? act.url : '';
      return { list: list.map((x) => ({ key: x.key, label: x.label, kind: x.kind, name: x.name, url: x.url, active: x.key === active })), active: active, activeUrl: node._folderCoverActive };
    });
  }
  function pickFolderCover(entry, node, key) {
    if (!node || !key) return false;
    const list = node._folderCands || [];
    if (list.length && !list.some((x) => x.key === key)) return false;
    saveFolderCoverPick(node.path || '', key);
    node._folderCoverP = null;
    return true;
  }
  function folderCoverScanMore(entry, node) {
    if (!node || !folderCoverCanScanMore(node)) return false;
    node._folderCoverLimit = Math.min(FOLDER_COVER_SCAN_MAX, folderCoverLimit(node) + FOLDER_COVER_SCAN);
    resetFolderCovers(node);
    return true;
  }
  function folderCoverUrl(entry, node) {
    if (!node) return Promise.resolve('');
    if (node._folderCoverP) return node._folderCoverP;
    const p = (async () => {
      try {
        const picked = folderCoverPickMap()[node.path || ''] || '';
        if (picked || (Array.isArray(node._folderCands) && node._folderCands.length)) {
          const data = await folderCoverCandidates(entry, node);
          if (data && data.activeUrl) return data.activeUrl;
        }
        const im = ((node.files || []).find((f) => f && f.file && FOLDER_COVER_RE.test(f.name))) || null;
        if (im) { const u = await coverUrlForFile(im.file); if (u) return u; }
        const audio = folderCoverAudio(node).slice(0, folderCoverLimit(node));
        for (const f of audio) { const u = await coverUrlForFile(f.file); if (u) return u; }
      } catch (e) { /* no cover */ }
      return '';
    })();
    node._folderCoverP = p;
    /* No cover now (folder not loaded yet, or no cover): do not keep the empty answer, so the next render tries again. */
    p.then((u) => { if (!u && node._folderCoverP === p) node._folderCoverP = null; });
    return p;
  }
  function coverSlotHTML(factory, cls) {
    const id = 'cv' + (++coverSlotSeq);
    coverSlots.set(id, factory);
    return '<span class="fc-covs ' + (cls || '') + '" data-cov="' + id + '" aria-hidden="true"></span>';
  }
  function coverPickHTML(factory) {
    const id = 'cp' + (++coverPickSeq);
    coverPickSlots.set(id, factory);
    return '<span class="fc-cov-picks" data-covpick="' + id + '" role="group" aria-label="Folder cover pictures"></span>';
  }
  function hydrateCovers(root) {
    const scope = root || document;
    const all = Array.from(document.querySelectorAll('[data-cov]'));
    if (coverSlots.size > all.length) {
      const live = new Set(all.map((e) => e.dataset.cov));
      for (const id of Array.from(coverSlots.keys())) if (!live.has(id)) coverSlots.delete(id);
    }
    const allPick = Array.from(document.querySelectorAll('[data-covpick]'));
    if (coverPickSlots.size > allPick.length) {
      const liveP = new Set(allPick.map((e) => e.dataset.covpick));
      for (const id of Array.from(coverPickSlots.keys())) if (!liveP.has(id)) coverPickSlots.delete(id);
    }
    if (!scope || !scope.querySelectorAll) return;
    scope.querySelectorAll('[data-cov]').forEach((el) => {
      if (el.dataset.covDone) return;
      const factory = coverSlots.get(el.dataset.cov);
      if (!factory) { el.classList.add('none'); return; }
      el.dataset.covDone = '1';
      Promise.resolve().then(factory).catch(() => '').then((url) => {
        if (!url) { el.classList.add('none'); return; }
        const img = document.createElement('img');
        img.className = 'fc-covthumb'; img.src = url; img.alt = ''; img.decoding = 'async';
        el.appendChild(img); el.classList.add('has');
      });
    });
    /* Build 113: cover candidate strip under a folder header. One button per picture; the active one is marked. */
    scope.querySelectorAll('[data-covpick]').forEach((el) => {
      if (el.dataset.covpickDone) return;
      const factory = coverPickSlots.get(el.dataset.covpick);
      if (!factory) { el.remove(); return; }
      el.dataset.covpickDone = '1';
      Promise.resolve().then(factory).catch(() => null).then((data) => {
        if (!data || !data.list || data.list.length < 2) { el.remove(); return; }
        el.replaceChildren();
        data.list.forEach((c) => {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'fc-cov-pick' + (c.active ? ' on' : '');
          b.setAttribute('data-action', 'folder-cover-pick');
          b.dataset.key = c.key; b.dataset.id = String(data.entryId); b.dataset.path = data.path || '';
          b.title = (c.active ? 'Current folder cover: ' : 'Use as the folder cover: ') + (c.label || c.name || 'cover') + (c.kind === 'audio' ? ' (inside the audio file)' : '');
          b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', String(Boolean(c.active)));
          const img = document.createElement('img'); img.src = c.url; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
          b.appendChild(img); el.appendChild(b);
        });
        el.classList.add('has');
      });
    });
  }
  /* ---------- folder rows ---------- */
  function folderRowHTML(folderEntry, dir) {
    const rel = dir.relPath;
    const key = keyFolder(folderEntry.id, rel);
    const sel = state.sel.has(key);
    const dc = Counts && Counts.nodeCounts(dir);
    return '<div class="fc-fold-row' + (sel ? ' sel' : '') + '" data-key="' + esc(key) + '">' +
      coverSlotHTML(() => folderCoverUrl(folderEntry, dir), 'fc-cov-row') +
      '<span class="fc-chip sm" style="--k:#8a6d1f" aria-hidden="true">DIR</span>' +
      '<div class="fc-fold-info">' +
        '<div class="fc-fold-name"><button type="button" data-action="folder-open" data-id="' + folderEntry.id + '" data-path="' + esc(rel) + '">' + esc(dir.name) + '</button></div>' +
        '<div class="fc-fold-meta"><span>Folder</span><span>' + esc(dir.path) + '</span>' + (dc ? '<span class="fc-fold-cnt">' + esc(Counts.short(dc)) + '</span>' : '') + '</div>' +
      '</div>' +
      '<div class="fc-fold-acts">' + folderLevelChipHTML(folderEntry, dir) + '<button class="btn sm" type="button" data-action="folder-open" data-id="' + folderEntry.id + '" data-path="' + esc(rel) + '">Open folder</button></div>' +
    '</div>';
  }
  function folderFileHTML(folderEntry, node, fileRec, index) {
    const ext = (fileRec.name.match(/\.([A-Za-z0-9_+-]{1,12})$/) || ['', ''])[1].toUpperCase().slice(0, 5) || '?';
    const rel = node.relPath;
    const label = esc(fileRec.name);
    const open = fileRec.file
      ? '<button type="button" data-action="folder-file" data-id="' + folderEntry.id + '" data-path="' + esc(rel) + '" data-index="' + index + '" title="Inspect this file">' + label + '</button>'
      : '<span>' + label + '</span>';
    const key = keyFile(folderEntry.id, rel, index);
    const sel = state.sel.has(key);
    return '<div class="fc-fold-row' + (fileRec.file ? '' : ' is-off') + (sel ? ' sel' : '') + '" data-key="' + esc(key) + '">' +
      (fileRec.file && ALBUM_EXTS.test(fileRec.name) ? coverSlotHTML(() => coverUrlForRec(fileRec), 'fc-cov-row') : '') +
      '<span class="fc-chip sm" style="--k:#57534e" aria-hidden="true">' + esc(ext.trim()) + '</span>' +
      '<div class="fc-fold-info">' +
        '<div class="fc-fold-name">' + open + '</div>' +
        '<div class="fc-fold-meta"><span>' + esc(fileRec.error || 'File') + '</span><span>' + esc(Hash.size(fileRec.size || 0)) + '</span>' + (fileRec.mtime ? '<span>' + esc(fmtDate(fileRec.mtime)) + '</span>' : '') + '</div>' +
      '</div>' +
      (fileRec.file ? '<div class="fc-fold-acts"><button class="btn sm" type="button" data-action="folder-file" data-id="' + folderEntry.id + '" data-path="' + esc(rel) + '" data-index="' + index + '">Inspect</button></div>' : '') +
    '</div>';
  }
  function dbAddCaseBtnHTML(folderEntry, node) {
    const lib = state.lib;
    if (!lib || !lib.name) return '';
    if (!state.dbAdding) {
      const list = node.relPath ? mapSavedList(folderEntry.savedPaths && folderEntry.savedPaths.get(node.relPath)) : savedList(folderEntry);
      if (list.length) return list.map((r) => '<span class="fc-pill ok" title="This folder is saved in database &quot;' + esc(r.name) + '&quot;.">In "' + esc(r.name) + '"</span>').join('');
    }
    const busy = Boolean(state.dbAdding);
    const where = lib.browser ? 'this browser' : 'the local server';
    return '<button class="btn sm primary fc-dbadd" type="button" data-action="db-add-case" data-id="' + folderEntry.id + '" data-path="' + esc(node.relPath || '') + '"' + (busy ? ' disabled' : '') +
      ' title="Save all files in this folder into database &quot;' + esc(lib.name) + '&quot; (' + where + '). Case files stay here for inspection.">Add folder to "' + esc(lib.name) + '"</button>';
  }
  function folderVerdictHTML(entry, node) {
    const moreCover = folderCoverCanScanMore(node) ? '<button class="btn sm fc-cov-more" type="button" data-action="folder-cover-more" data-id="' + entry.id + '" data-path="' + esc(node.relPath || '') + '" title="Check the next 20 audio files for more covers">Scan more cover files</button>' : '';
    const audioN = node && node.loaded ? (node.files || []).filter((f) => f.file && ALBUM_EXTS.test(f.name)).length : 0;
    return coverSlotHTML(() => folderCoverUrl(entry, node), 'fc-cov-hero') + moreCover +
      coverPickHTML(() => folderCoverCandidates(entry, node).then((d) => ({ entryId: entry.id, path: node.relPath || '', list: d.list }))) +
      '<span class="fc-chip" style="--k:#8a6d1f">DIR</span>' +
      '<div class="fc-vtext">' +
      '<h2 title="' + esc(node.path) + '">' + esc(node.name) + '</h2>' +
      '<p class="fc-vline"><strong>Folder</strong> · ' + esc(node.path) + '</p>' +
      '<p class="fc-say">Press a folder below to go into it, or press a file to inspect it.</p>' +
      '</div>' +
      '<div class="fc-vflags"><span class="fc-pill dim">' + esc(folderMetaText(node)) + '</span>' + (audioN ? '<span class="fc-pill dim" title="Audio files in this folder">' + audioN + ' audio</span>' : '') + folderLevelChipHTML(entry, node) +
      '<button class="btn sm" type="button" data-action="album-folder" data-id="' + entry.id + '" title="Guess the album name and artist of each folder and audio file here, look them up on MusicBrainz, iTunes or Discogs, and compare the names and years.">Album names…</button>' +
      '<button class="btn sm" type="button" data-action="tag-edit" data-id="' + entry.id + '" title="Edit the audio tags in this folder in a table, save them into the audio files, use masks and functions, and look up tracks on AcoustID.">Tag editor…</button>' +
      '<button class="btn sm" type="button" data-action="organize" data-id="' + entry.id + '" data-path="' + esc(node.relPath || '') + '" title="Sort and rename the music in this folder into your layout. Preview first; you can undo.">Organize…</button>' +
      dbAddCaseBtnHTML(entry, node) + LIB_ADD_BTN + '</div>';
  }
  /* Tags of the audio files in a folder, shown as a table with columns (read once per folder). */
  /* Column order for the Audio tags table (Build 97 shows all tag fields). Labels come from FileCraftTagWrite,
     so the table and the tag editor use one field list. */
  const FOLDER_TAG_ORDER = ['title', 'artist', 'albumArtist', 'album', 'track', 'disc', 'year', 'genre', 'label', 'catno', 'comment', 'composer', 'bpm', 'copyright', 'titleSort', 'artistSort', 'albumArtistSort', 'albumSort', 'musicbrainzTrackId', 'musicbrainzReleaseId', 'musicbrainzReleaseTrackId', 'musicbrainzReleaseGroupId', 'musicbrainzArtistId', 'musicbrainzAlbumArtistId'];
  function folderTagCols() {
    const Tw = window.FileCraftTagWrite;
    if (!Tw || !Array.isArray(Tw.FIELDS)) return FOLDER_TAG_ORDER.map((k) => [k, k]);
    return FOLDER_TAG_ORDER.filter((k) => Tw.FIELDS.indexOf(k) >= 0).map((k) => [k, (Tw.FIELD_LABELS && Tw.FIELD_LABELS[k]) || k]);
  }
  function folderTagsHTML(folderEntry, node) {
    const all = (node.files || []).filter((f) => f.file && ALBUM_EXTS.test(f.name));
    if (!all.length) return '';
    const list = all.slice(0, 300), cols = folderTagCols();
    let out = '<div class="fc-tagwrap"><div class="fc-taghead"><b>Audio tags</b> <span class="fc-dim">' + all.length + ' audio file' + (all.length === 1 ? '' : 's') + ' in this folder' + (all.length > 300 ? ' (showing the first 300)' : '') + '. Tags are read from the files; nothing is changed.</span></div>';
    if (node._tagsBusy) return out + '<div class="fc-fold-note">Reading audio tags…</div></div>';
    out += '<div class="fc-tagscroll"><table class="fc-tagtable"><thead><tr><th>File</th>' + cols.map((c) => '<th>' + c[1] + '</th>').join('') + '<th>Size</th><th>Modified</th></tr></thead><tbody>';
    list.forEach((f) => {
      const t = f.tags || {};
      out += '<tr><td class="fc-tagfile">' + (f.file ? coverSlotHTML(() => coverUrlForRec(f), 'fc-cov-row') : '') + '<button type="button" data-action="folder-file" data-id="' + folderEntry.id + '" data-path="' + esc(node.relPath || '') + '" data-index="' + node.files.indexOf(f) + '" title="Inspect this file">' + esc(f.name) + '</button></td>' +
        cols.map((c) => '<td>' + (t[c[0]] ? esc(t[c[0]]) : '<span class="fc-dim">—</span>') + '</td>').join('') +
        '<td>' + esc(Hash.size(f.size || 0)) + '</td><td>' + (f.mtime ? esc(fmtDate(f.mtime)) : '') + '</td></tr>';
    });
    out += '</tbody></table></div></div>';
    return out;
  }
  /* Read the tags of the audio files in a folder for the table (first 300 audio files; saved on the folder node). */
  function ensureFolderTags(entry, node) {
    const A = window.FileCraftAlbums;
    if (!A || !node || !node.files || node._tagsDone || node._tagsBusy) return;
    /* Not loaded yet: wait for the folder load. Do not mark the read as done with an empty file list. */
    if (!node.loaded) return;
    const list = node.files.filter((f) => f.file && typeof f.file.slice === 'function' && ALBUM_EXTS.test(f.name)).slice(0, 300);
    if (!list.length) { node._tagsDone = true; return; }
    node._tagsBusy = true;
    (async () => {
      for (const f of list) {
        if (f.tags !== undefined) continue;
        try { f.tags = typeof A.readFileTags === 'function' ? await A.readFileTags(f.file) : A.parseTags(await f.file.slice(0, 512 * 1024).arrayBuffer()); }
        catch (e) { f.tags = {}; }
      }
      node._tagsBusy = false;
      node._tagsDone = true;
      const cur = activeEntry();
      if (cur && cur.type === 'folder' && cur.id === entry.id && (cur.openPath || '') === (node.relPath || '')) renderMain();
    })();
  }
  function folderPanelHTML(folderEntry, node) {
    const parts = [];
    const crumbs = [{ name: folderEntry.name, path: '' }];
    let acc = '';
    for (const part of String(node.relPath || '').split('/').filter(Boolean)) {
      acc = acc ? acc + '/' + part : part;
      crumbs.push({ name: part, path: acc });
    }
    parts.push('<div class="fc-fold-crumbs" aria-label="Folder path">' +
      crumbs.map((c, i) => (i ? '<span>/</span>' : '') + (i === crumbs.length - 1
        ? '<span aria-current="page">' + esc(c.name) + '</span>'
        : '<button type="button" data-action="folder-open" data-id="' + folderEntry.id + '" data-path="' + esc(c.path) + '">' + esc(c.name) + '</button>')).join('') +
      '</div>');
    if (node.error) parts.push('<div class="fc-fold-note bad">' + esc(node.error) + '</div>');
    if (!node.loaded) { parts.push('<div class="fc-fold-empty">Reading folder…</div>'); return parts.join(''); }
    const rows = [];
    for (const d of node.dirs) rows.push(folderRowHTML(folderEntry, d));
    for (let i = 0; i < node.files.length; i++) rows.push(folderFileHTML(folderEntry, node, node.files[i], i));
    if (!rows.length) { if (!node.error) parts.push('<div class="fc-fold-empty">This folder is empty.</div>'); }
    else parts.push('<div class="fc-fold-list">' + rows.join('') + '</div>');
    parts.push(folderTagsHTML(folderEntry, node));
    return parts.join('');
  }

  /* ---------- file tree sidebar ---------- */
  function catalogInfoForName(name) {
    const rawExt = Identify.extOf(name) || '';
    let t = null;
    const cat = window.FileCraftTypes;
    if (cat && cat.byExt && rawExt) {
      t = cat.byExt[rawExt];
      if (t && t.aliasOf && cat.byExt[t.aliasOf]) t = cat.byExt[t.aliasOf];
    }
    if (!t) {
      const up = rawExt ? rawExt.toUpperCase().slice(0, 5) : '?';
      return { ext: up, rawExt, kind: 'other', family: rawExt ? up + ' file' : 'Unknown file' };
    }
    return { ext: (t.ext || rawExt).toUpperCase().slice(0, 5), rawExt, kind: t.kind || 'other', family: t.name || ((rawExt || '').toUpperCase() + ' file') };
  }
  function typeLabelFor(name, verdict) {
    const v = verdict || {};
    const raw = Identify.extOf(name || '') || '';
    const cat = window.FileCraftTypes;
    const known = !!(cat && cat.byExt && raw && cat.byExt[raw]);
    const fam = v.family || 'File';
    if (raw && !known) {
      const up = raw.toUpperCase();
      return up + ' file' + (fam && fam !== 'Unknown file' && fam !== up + ' file' ? ' · ' + fam : '');
    }
    return fam;
  }
  function treeFileInfo(fileRec, entry) {
    const infoName = fileRec.name || (entry && entry.name) || '';
    const base = catalogInfoForName(infoName);
    if (entry && entry.verdict) {
      const v = entry.verdict;
      const cat = window.FileCraftTypes;
      const known = cat && cat.byExt && cat.byExt[base.rawExt];
      const chip = !known && base.rawExt ? base.rawExt.toUpperCase().slice(0, 5) : ((v.ext || base.rawExt || '?').toUpperCase().slice(0, 5));
      const family = !known && base.rawExt ? typeLabelFor(infoName, v) : (v.family || base.family);
      return { chip, kind: v.kind || base.kind, family, rawExt: base.rawExt, mismatch: Boolean(v.mismatch), entry };
    }
    return { chip: base.ext, kind: base.kind, family: base.family, rawExt: base.rawExt, mismatch: false, entry: entry || null };
  }
  /* Boolean type and name-language flags (Build 95). FileCraftFlags holds the pure group and match
     logic; these helpers read the file kind and the name language for one tree row. */
  function treeItemLang(name) {
    const N = window.FileCraftNames;
    if (!N) return '';
    if (typeof N.langFlag === 'function') return N.langFlag(name);
    return typeof N.langOf === 'function' ? N.langOf(name) : '';
  }
  function langChipHTML(name) {
    const code = treeItemLang(name);
    if (!code) return '';
    const F = window.FileCraftFlags, N = window.FileCraftNames;
    const label = N && typeof N.langName === 'function' ? N.langName(code) : code;
    const en = (F ? F.langBucket(code) : code) === 'en';
    return ' <span class="fc-flag fc-lang' + (en ? ' is-en' : '') + '" title="Name language: ' + esc(label) + '">' + esc(String(code).toUpperCase()) + '</span>';
  }
  function fileFlags(info) {
    const F = window.FileCraftFlags, out = {};
    if (F) F.addKind(out, info && info.kind);
    return out;
  }
  function flagChipsHTML(flags, where) {
    const F = window.FileCraftFlags;
    if (!F || !flags) return '';
    return F.flagList(flags).map((x) => ' <span class="fc-flag" title="' + esc((where || 'Files') + ': ' + x.label + ' ' + x.count) + '">' + esc(x.label) + ' ' + x.count + '</span>').join('');
  }
  function nodeOwnFlags(node) {
    const F = window.FileCraftFlags;
    if (!F || !node || !node.loaded) return {};
    const out = {};
    for (const f of node.files || []) {
      const opened = state.entries.find((e) => e && e.type !== 'folder' && e.sourceFile === f);
      F.addKind(out, treeFileInfo(f, opened).kind);
    }
    return out;
  }
  function treeFilterActive() { return !!(state.treeQ || state.treeType || state.treeKinds.size || state.treeLangs.size || state.treeReads.size); }
  /* What a file is to read: book, magazine, newspaper or comic book, as the Library shelves it, or a lesson that goes with a book (set by hand). */
  const READS = [['books', 'Book', 'Bk'], ['magazines', 'Magazine', 'Mg'], ['newspapers', 'Newspaper', 'Np'], ['comics', 'Comic book', 'Cm'], ['lessons', 'Audio or video lesson for a book', 'Ls']];
  function readOf(name, size, path) {
    const at = shelfOf(name, size, path);
    return at && READS.some((r) => r[0] === at.shelf) ? at.shelf : '';
  }
  const readLabel = (id) => (READS.find((r) => r[0] === id) || ['', ''])[1];
  function readChipHTML(id) {
    const r = READS.find((x) => x[0] === id);
    return '<span class="fc-chip sm fc-read ' + id + '" title="' + r[1] + '" role="img" aria-label="' + r[1] + '">' + r[2] + '</span>';
  }
  /* The file type chip, then one second slot: the reading type icon, or else the cover picture. */
  function typeChipHTML(chip, color, read, cover) {
    return '<span class="fc-typecol"><span class="fc-chip sm" style="--k:' + color + '">' + esc(chip) + '</span>' + (read ? readChipHTML(read) : cover || '') + '</span>';
  }
  /* Music and video keep the small shelf chip; reading matter has the type icon instead. */
  function mediaChip(name, size, path) { return readOf(name, size, path) ? '' : shelfChip(name, size, path); }
  /* The list order chosen under "Sort": by reading type (then name), by name, or as added. */
  function treeSorted(list, nameOf, readFor) {
    if (!state.treeSort) return list;
    const rank = (x) => { if (state.treeSort !== 'read') return 0; const i = READS.findIndex((r) => r[0] === readFor(x)); return i < 0 ? READS.length : i; };
    return list.slice().sort((a, b) => rank(a) - rank(b) || nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true, sensitivity: 'base' }));
  }
  function treeItemMatches(info, name, path, flags, reads) {
    if (state.treeReads.size && !(reads || []).some((r) => state.treeReads.has(r))) return false;
    const type = state.treeType;
    if (type) {
      if (type === 'folder') { if (!info.isFolder) return false; }
      else if (info.isFolder) return false;
      else if (type === 'pdf') {
        if (!(info.rawExt === 'pdf' || (info.entry && info.entry.verdict && info.entry.verdict.ext === 'pdf'))) return false;
      } else if ((info.kind || 'other') !== type) return false;
    }
    const F = window.FileCraftFlags;
    if (F && state.treeKinds.size && !F.matchesKind(flags || {}, Array.from(state.treeKinds))) return false;
    if (F && state.treeLangs.size && !F.matchesLang(treeItemLang(name), Array.from(state.treeLangs))) return false;
    const q = state.treeQ.toLowerCase();
    const words = info.isFolder ? '' : (reads || []).map(readLabel).join(' ');
    if (q) return (String(name || '') + ' ' + String(path || '') + ' ' + words).toLowerCase().indexOf(q) >= 0;
    return true;
  }
  function treeFolderHTML(entry, node, depth, out) {
    const key = keyFolder(entry.id, node.relPath);
    const open = state.expanded.has(key);
    const sel = state.sel.has(key);
    const on = entry.id === state.active && entry.type === 'folder' && (entry.openPath || '') === node.relPath;
    const d = Math.min(depth, 8);
    const saved = depth === 0 ? savedList(entry) : mapSavedList(entry.savedPaths && entry.savedPaths.get(node.relPath));
    const meta = savedChipsInline(saved, depth === 0) + esc(folderMetaLine(node)) + ' · ' + esc(node.path) + (node.loaded ? flagChipsHTML(nodeOwnFlags(node), 'Files in this folder') : '') + langChipHTML(node.name);
    state.flatKeys.push(key);
    out.push('<li class="fc-item fc-item-folder fc-tree-row' + (on ? ' on' : '') + (sel ? ' sel' : '') + '" data-key="' + esc(key) + '" role="treeitem" aria-selected="' + (sel ? 'true' : 'false') + '" style="--d:' + d + '">' +
      selBoxHTML(key, node.name, sel) +
      '<button class="fc-twisty" type="button" data-action="tree-toggle" data-id="' + entry.id + '" data-path="' + esc(node.relPath) + '" aria-label="' + (open ? 'Collapse ' : 'Expand ') + esc(node.name) + '">' + (open ? '▾' : '▸') + '</button>' +
      '<button class="fc-item-main" type="button" data-action="folder-open" data-id="' + entry.id + '" data-key="' + esc(key) + '" data-path="' + esc(node.relPath) + '"' + (on ? ' aria-current="true"' : '') + ' title="' + esc(node.path) + '">' +
      typeChipHTML('DIR', '#8a6d1f', '', coverSlotHTML(() => folderCoverUrl(entry, node), 'fc-cov-tree')) +
      '<span class="fc-item-text"><span class="fc-item-name">' + esc(node.name) + '</span>' +
      '<span class="fc-item-meta">' + meta + '</span></span></button>' +
      folderLevelChipHTML(entry, node) +
      (depth === 0 ? '<button class="fc-item-x" data-action="remove" data-id="' + entry.id + '" title="Remove from the list" aria-label="Remove ' + esc(node.name) + '">×</button>' : '') +
      '</li>');
    if (!open) return;
    if (!node.loaded) { out.push('<li class="fc-tree-note" style="--d:' + Math.min(depth + 1, 8) + '">' + (node.error ? esc(node.error) : 'Reading folder…') + '</li>'); return; }
    if (node.error) out.push('<li class="fc-tree-note bad" style="--d:' + Math.min(depth + 1, 8) + '">' + esc(node.error) + '</li>');
    for (const sub of node.dirs) treeFolderHTML(entry, sub, depth + 1, out);
    const order = treeSorted(node.files.map((f, i) => i), (i) => node.files[i].name, (i) => readOf(node.files[i].name, node.files[i].size, (node.relPath ? node.relPath + '/' : '') + node.files[i].name));
    for (const i of order) treeFileRowHTML(entry, node, node.files[i], i, depth + 1, out);
    if (!node.dirs.length && !node.files.length && !node.error) out.push('<li class="fc-tree-note" style="--d:' + Math.min(depth + 1, 8) + '">Empty folder</li>');
  }
  function treeFileRowHTML(folderEntry, node, fileRec, index, depth, out) {
    const opened = state.entries.find((e) => e && e.type !== 'folder' && e.sourceFile === fileRec);
    const info = treeFileInfo(fileRec, opened);
    const color = (Identify.KINDS[info.kind] || Identify.KINDS.other).color;
    const on = opened && opened.id === state.active;
    const key = keyFile(folderEntry.id, node.relPath, index);
    const sel = state.sel.has(key);
    const rel = (node.relPath ? node.relPath + '/' : '') + fileRec.name;
    const saved = mapSavedList(folderEntry.savedFiles && folderEntry.savedFiles.get(rel));
    const meta = savedChipsInline(saved, false) + mediaChip(fileRec.name, fileRec.size, rel) + Hash.size(fileRec.size || 0) + ' · ' + (info.mismatch ? '<span class="fc-mis">mislabeled</span> · ' : '') + esc(info.family) + langChipHTML(fileRec.name);
    state.flatKeys.push(key);
    out.push('<li class="fc-item fc-tree-row fc-tree-file' + (on ? ' on' : '') + (sel ? ' sel' : '') + '" data-key="' + esc(key) + '" role="treeitem" aria-selected="' + (sel ? 'true' : 'false') + '" style="--d:' + Math.min(depth, 8) + '">' +
      selBoxHTML(key, fileRec.name, sel) +
      '<span class="fc-twisty fc-twisty-gap" aria-hidden="true"></span>' +
      '<button class="fc-item-main" type="button" data-action="folder-file" data-id="' + folderEntry.id + '" data-key="' + esc(key) + '" data-path="' + esc(node.relPath) + '" data-index="' + index + '"' + (on ? ' aria-current="true"' : '') + ' title="' + esc(fileRec.path) + '">' +
      typeChipHTML(info.chip, color, readOf(fileRec.name, fileRec.size, rel), fileRec.file && ALBUM_EXTS.test(fileRec.name) ? coverSlotHTML(() => coverUrlForRec(fileRec), 'fc-cov-tree') : '') +
      '<span class="fc-item-text"><span class="fc-item-name">' + esc(fileRec.name) + '</span>' +
      '<span class="fc-item-meta">' + meta + '</span></span></button>' +
      '</li>');
  }
  function treeRootFileHTML(e) {
    const info = treeFileInfo({ name: e.name, size: e.size, path: e.name }, e);
    const color = (Identify.KINDS[info.kind] || Identify.KINDS.other).color;
    const on = e.id === state.active;
    const key = keyRoot(e.id);
    const sel = state.sel.has(key);
    const saved = savedList(e);
    const meta = savedChipsInline(saved, true) + mediaChip((e.file || e).name, e.size, e.name) + Hash.size(e.size) + ' · ' + (info.mismatch ? '<span class="fc-mis">mislabeled</span> · ' : '') + esc(info.family) + langChipHTML(e.name);
    state.flatKeys.push(key);
    return '<li class="fc-item fc-tree-row' + (on ? ' on' : '') + (sel ? ' sel' : '') + '" data-key="' + esc(key) + '" role="treeitem" aria-selected="' + (sel ? 'true' : 'false') + '" style="--d:0">' +
      selBoxHTML(key, e.name, sel) +
      '<span class="fc-twisty fc-twisty-gap" aria-hidden="true"></span>' +
      '<button class="fc-item-main" type="button" data-action="select" data-id="' + e.id + '" data-key="' + esc(key) + '"' + (on ? ' aria-current="true"' : '') + ' title="' + esc(e.name) + '">' +
      typeChipHTML(info.chip, color, readOf((e.file || e).name, e.size, e.name), ALBUM_EXTS.test(e.name) ? coverSlotHTML(() => (e.sourceFile ? coverUrlForRec(e.sourceFile) : coverUrlForFile(e.file)), 'fc-cov-tree') : '') +
      '<span class="fc-item-text"><span class="fc-item-name">' + esc(e.name) + '</span>' +
      '<span class="fc-item-meta">' + meta + '</span></span></button>' +
      '<button class="fc-item-x" data-action="remove" data-id="' + e.id + '" title="Remove from the list" aria-label="Remove ' + esc(e.name) + '">×</button></li>';
  }
  function treeFlatRowHTML(item) {
    if (item.kind === 'folder') {
      const key = keyFolder(item.entry.id, item.node.relPath);
      const sel = state.sel.has(key);
      const saved = item.node.relPath === '' ? savedList(item.entry) : mapSavedList(item.entry.savedPaths && item.entry.savedPaths.get(item.node.relPath));
      const meta = savedChipsInline(saved, item.node.relPath === '') + esc(folderMetaLine(item.node)) + ' · ' + esc(item.node.path) + flagChipsHTML(item.flags, 'Files inside') + langChipHTML(item.node.name);
      state.flatKeys.push(key);
      return '<li class="fc-item fc-item-folder fc-tree-row' + (sel ? ' sel' : '') + '" data-key="' + esc(key) + '" role="treeitem" aria-selected="' + (sel ? 'true' : 'false') + '" style="--d:0">' +
        selBoxHTML(key, item.node.name, sel) +
        '<span class="fc-twisty fc-twisty-gap" aria-hidden="true"></span>' +
        '<button class="fc-item-main" type="button" data-action="folder-open" data-id="' + item.entry.id + '" data-key="' + esc(key) + '" data-path="' + esc(item.node.relPath) + '" title="' + esc(item.node.path) + '">' +
        typeChipHTML('DIR', '#8a6d1f', '', coverSlotHTML(() => folderCoverUrl(item.entry, item.node), 'fc-cov-tree')) +
        '<span class="fc-item-text"><span class="fc-item-name">' + esc(item.node.name) + '</span>' +
        '<span class="fc-item-meta">' + meta + '</span></span></button>' + folderLevelChipHTML(item.entry, item.node) + '</li>';
    }
    if (item.kind === 'rootfile') {
      const info = item.info, e = item.entry;
      const color = (Identify.KINDS[info.kind] || Identify.KINDS.other).color;
      const key = keyRoot(e.id);
      const sel = state.sel.has(key);
      const saved = savedList(e);
      const meta = savedChipsInline(saved, true) + mediaChip((e.file || e).name, e.size, e.name) + Hash.size(e.size) + ' · ' + (info.mismatch ? '<span class="fc-mis">mislabeled</span> · ' : '') + esc(info.family) + langChipHTML(e.name);
      state.flatKeys.push(key);
      return '<li class="fc-item fc-tree-row' + (sel ? ' sel' : '') + '" data-key="' + esc(key) + '" role="treeitem" aria-selected="' + (sel ? 'true' : 'false') + '" style="--d:0">' +
        selBoxHTML(key, e.name, sel) +
        '<span class="fc-twisty fc-twisty-gap" aria-hidden="true"></span>' +
        '<button class="fc-item-main" type="button" data-action="select" data-id="' + e.id + '" data-key="' + esc(key) + '" title="' + esc(e.name) + '">' +
        typeChipHTML(info.chip, color, readOf((e.file || e).name, e.size, e.name)) +
        '<span class="fc-item-text"><span class="fc-item-name">' + esc(e.name) + '</span>' +
        '<span class="fc-item-meta">' + meta + '</span></span></button>' + '</li>';
    }
    const info = item.info, rec = item.fileRec;
    const color = (Identify.KINDS[info.kind] || Identify.KINDS.other).color;
    const key = keyFile(item.folderEntry.id, item.node.relPath, item.index);
    const sel = state.sel.has(key);
    const rel = (item.node.relPath ? item.node.relPath + '/' : '') + rec.name;
    const saved = mapSavedList(item.folderEntry.savedFiles && item.folderEntry.savedFiles.get(rel));
    const meta = savedChipsInline(saved, false) + mediaChip(rec.name, rec.size, rel) + Hash.size(rec.size || 0) + ' · ' + (info.mismatch ? '<span class="fc-mis">mislabeled</span> · ' : '') + esc(info.family) + langChipHTML(rec.name);
    state.flatKeys.push(key);
    return '<li class="fc-item fc-tree-row' + (sel ? ' sel' : '') + '" data-key="' + esc(key) + '" role="treeitem" aria-selected="' + (sel ? 'true' : 'false') + '" style="--d:0">' +
      selBoxHTML(key, rec.name, sel) +
      '<span class="fc-twisty fc-twisty-gap" aria-hidden="true"></span>' +
      '<button class="fc-item-main" type="button" data-action="folder-file" data-id="' + item.folderEntry.id + '" data-key="' + esc(key) + '" data-path="' + esc(item.node.relPath) + '" data-index="' + item.index + '" title="' + esc(rec.path) + '">' +
      typeChipHTML(info.chip, color, readOf(rec.name, rec.size, rel), rec.file && ALBUM_EXTS.test(rec.name) ? coverSlotHTML(() => coverUrlForRec(rec), 'fc-cov-tree') : '') +
      '<span class="fc-item-text"><span class="fc-item-name">' + esc(rec.name) + '</span>' +
      '<span class="fc-item-meta">' + meta + '</span></span></button>' +
      '</li>';
  }
  function collectTreeMatches(out) {
    const F = window.FileCraftFlags;
    const flagMemo = new Map();
    /* All files inside one folder at any depth, merged into one flag count per kind group. */
    const nodeFlags = (node) => {
      if (!node || !node.loaded || !F) return {};
      if (flagMemo.has(node)) return flagMemo.get(node);
      const acc = {};
      for (const f of node.files || []) {
        const opened = state.entries.find((e) => e && e.type !== 'folder' && e.sourceFile === f);
        F.addKind(acc, treeFileInfo(f, opened).kind);
      }
      for (const d of node.dirs || []) F.mergeInto(acc, nodeFlags(d));
      flagMemo.set(node, acc);
      return acc;
    };
    const readMemo = new Map();
    const relOf = (node, f) => (node.relPath ? node.relPath + '/' : '') + f.name;
    const nodeReads = (node) => {
      if (!node || !node.loaded) return [];
      if (readMemo.has(node)) return readMemo.get(node);
      const acc = new Set((node.files || []).map((f) => readOf(f.name, f.size, relOf(node, f))));
      for (const d of node.dirs || []) for (const r of nodeReads(d)) acc.add(r);
      const list = Array.from(acc).filter(Boolean);
      readMemo.set(node, list);
      return list;
    };
    const addFile = (folderEntry, node, fileRec, index) => {
      const opened = state.entries.find((e) => e && e.type !== 'folder' && e.sourceFile === fileRec);
      const info = treeFileInfo(fileRec, opened); info.isFolder = false;
      const flags = fileFlags(info);
      const read = readOf(fileRec.name, fileRec.size, relOf(node, fileRec));
      if (treeItemMatches(info, fileRec.name, fileRec.path, flags, [read])) out.push({ kind: 'file', folderEntry, node, fileRec, index, info, flags });
    };
    const addFolder = (entry, node) => {
      const info = { isFolder: true, kind: 'folder', family: 'Folder', chip: 'DIR', rawExt: '', entry: null };
      const flags = nodeFlags(node);
      if (treeItemMatches(info, node.name, node.path, flags, nodeReads(node))) out.push({ kind: 'folder', entry, node, info, flags });
      if (!node.loaded) return;
      for (const d of node.dirs) addFolder(entry, d);
      for (let i = 0; i < node.files.length; i++) addFile(entry, node, node.files[i], i);
    };
    for (const e of state.entries) {
      if (e.hidden) continue;
      if (e.type === 'folder') addFolder(e, e.node);
      else {
        const info = treeFileInfo({ name: e.name, size: e.size, path: e.name }, e); info.isFolder = false;
        if (treeItemMatches(info, e.name, e.name, fileFlags(info), [readOf((e.file || e).name, e.size, e.name)])) out.push({ kind: 'rootfile', entry: e, info });
      }
    }
  }
  async function loadAllTreeNodes() {
    const token = ++state.treeToken;
    if (!treeFilterActive()) { state.treeBusy = false; renderSidebar(); return; }
    state.treeBusy = true; renderSidebar();
    const roots = state.entries.filter((e) => !e.hidden && e.type === 'folder');
    const visit = async (node) => {
      if (token !== state.treeToken) return;
      await loadFolderNode(node);
      if (token !== state.treeToken) return;
      for (const d of node.dirs) { await visit(d); if (token !== state.treeToken) return; }
    };
    for (const e of roots) { await visit(e.node); if (token !== state.treeToken) return; }
    if (token !== state.treeToken) return;
    state.treeBusy = false;
    renderSidebar();
  }
  function treeFilterChanged() {
    state.treeQ = (($('fc-tree-q') && $('fc-tree-q').value) || '').trim();
    state.treeType = ($('fc-tree-type') && $('fc-tree-type').value) || '';
    if (treeFilterActive()) loadAllTreeNodes();
    else { state.treeToken++; state.treeBusy = false; renderSidebar(); }
  }
  /* Tick boxes and folder view buttons for the boolean kind and name-language flags of the Case files filter. */
  function syncTreeFlagBoxes() {
    const F = window.FileCraftFlags;
    if (!F) return;
    document.querySelectorAll('#fc-tree-kinds input').forEach((c) => { c.checked = state.treeKinds.has(c.dataset.treeKind); });
    document.querySelectorAll('#fc-tree-langs input').forEach((c) => { c.checked = state.treeLangs.has(c.dataset.treeLang); });
    document.querySelectorAll('#fc-tree-reads input').forEach((c) => { c.checked = state.treeReads.has(c.dataset.treeRead); });
    const cur = state.treeReads.size ? '' : F.viewFor(state.treeKinds, state.treeLangs);
    document.querySelectorAll('#fc-tree-views [data-tree-view]').forEach((b) => { b.setAttribute('aria-pressed', b.dataset.treeView === cur ? 'true' : 'false'); });
  }
  /* Folder views: one press sets the Inside and Name ticks; press the active view again to go back to All. */
  function applyTreeView(id) {
    const F = window.FileCraftFlags;
    if (!F) return;
    const v = F.viewById(id) || F.viewById('all');
    const cur = F.viewFor(state.treeKinds, state.treeLangs);
    const pick = (v.id !== 'all' && cur === v.id) ? F.viewById('all') : v;
    state.treeKinds = new Set(pick.kinds);
    state.treeLangs = new Set(pick.langs);
    if (pick.id === 'all') state.treeReads.clear();
    syncTreeFlagBoxes();
    treeFilterChanged();
  }
  function buildTreeFlagControls() {
    const F = window.FileCraftFlags;
    const kinds = $('fc-tree-kinds'), langs = $('fc-tree-langs'), views = $('fc-tree-views');
    if (!F || !kinds || !langs) return;
    kinds.innerHTML = '<span class="fc-flaglab" title="A folder shows when every ticked kind is inside it at any depth. A file shows when its own kind is ticked.">Inside:</span>' +
      F.GROUPS.map((g) => '<label class="fc-flagpick"><input type="checkbox" data-tree-kind="' + g.id + '"> ' + esc(g.label) + '</label>').join('');
    langs.innerHTML = '<span class="fc-flaglab" title="A folder or file shows when its name language is one of the ticked ones. EN = English letters or words.">Name:</span>' +
      F.LANGS.map((l) => '<label class="fc-flagpick"><input type="checkbox" data-tree-lang="' + l.id + '"> ' + esc(l.label) + '</label>').join('');
    if (views) {
      views.innerHTML = '<span class="fc-flaglab" title="Folder views set the Inside and Name ticks for you. Press the active view again to show all.">Views:</span>' +
        F.VIEWS.map((v) => '<button class="fc-viewbtn" type="button" data-tree-view="' + v.id + '" aria-pressed="false" title="' + esc(v.hint) + '">' + esc(v.label) + '</button>').join('');
      views.addEventListener('click', (e) => {
        const b = e.target && e.target.closest ? e.target.closest('[data-tree-view]') : null;
        if (b) applyTreeView(b.dataset.treeView);
      });
    }
    const onChange = (e) => {
      const t = e.target;
      if (!t || !t.dataset) return;
      if (t.dataset.treeKind) {
        if (t.checked) state.treeKinds.add(t.dataset.treeKind); else state.treeKinds.delete(t.dataset.treeKind);
        syncTreeFlagBoxes();
        treeFilterChanged();
      } else if (t.dataset.treeLang) {
        if (t.checked) state.treeLangs.add(t.dataset.treeLang); else state.treeLangs.delete(t.dataset.treeLang);
        syncTreeFlagBoxes();
        treeFilterChanged();
      } else if (t.dataset.treeRead) {
        if (t.checked) state.treeReads.add(t.dataset.treeRead); else state.treeReads.delete(t.dataset.treeRead);
        syncTreeFlagBoxes();
        treeFilterChanged();
      }
    };
    const reads = $('fc-tree-reads');
    if (reads) {
      reads.innerHTML = '<span class="fc-flaglab" title="Shows every file of any ticked type, and folders that hold one.">Read:</span>' +
        READS.map((r) => '<label class="fc-flagpick"><input type="checkbox" data-tree-read="' + r[0] + '"> ' + readChipHTML(r[0]) + ' ' + r[1] + '</label>').join('') +
        '<label class="fc-flagpick">Sort <select id="fc-tree-sort" aria-label="Sort the file list"><option value="">As added</option><option value="name">Name</option><option value="read">Book, magazine…</option></select></label>';
      reads.addEventListener('change', onChange);
      $('fc-tree-sort').addEventListener('change', (e) => { state.treeSort = e.target.value; renderSidebar(); });
    }
    kinds.addEventListener('change', onChange);
    langs.addEventListener('change', onChange);
    syncTreeFlagBoxes();
  }
  function renderSidebar() {
    if (Counts) Counts.bump();
    const list = $('fc-list');
    if (!list) return;
    const keepScroll = list.scrollTop;
    const roots = state.entries.filter((e) => !e.hidden);
    $('fc-count').textContent = roots.length ? '(' + roots.length + ')' : '';
    $('fc-clear').disabled = !roots.length;
    const namesBtn = $('fc-names-btn');
    if (namesBtn) namesBtn.disabled = !roots.length;
    state.flatKeys = [];
    if (!roots.length) {
      list.innerHTML = '<li class="fc-tree-note">No case files yet. Use <b>Add file…</b> or <b>Add folder…</b>.</li>';
      state.sel.clear(); state.selAnchor = '';
      finishSidebar();
      return;
    }
    if (treeFilterActive()) {
      if (state.treeBusy) { list.innerHTML = '<li class="fc-tree-note">Reading folder names…</li>'; finishSidebar(); return; }
      const matches = [];
      collectTreeMatches(matches);
      if (!matches.length) {
        list.innerHTML = '<li class="fc-tree-note">No files match this search or type.</li>';
        finishSidebar(); return;
      }
      const nameOf = (m) => (m.kind === 'folder' ? m.node.name : m.kind === 'file' ? m.fileRec.name : m.entry.name);
      const readFor = (m) => (m.kind === 'file' ? readOf(m.fileRec.name, m.fileRec.size, (m.node.relPath ? m.node.relPath + '/' : '') + m.fileRec.name) : m.kind === 'rootfile' ? readOf((m.entry.file || m.entry).name, m.entry.size, m.entry.name) : '');
      list.innerHTML = treeSorted(matches, nameOf, readFor).slice(0, 300).map(treeFlatRowHTML).join('') + (matches.length > 300 ? '<li class="fc-tree-note">Showing the first 300 matches.</li>' : '');
      hydrateCovers(list);
      list.scrollTop = keepScroll;
      finishSidebar();
      return;
    }
    const out = [];
    const rootList = state.treeSort
      ? roots.filter((e) => e.type === 'folder').concat(treeSorted(roots.filter((e) => e.type !== 'folder'), (e) => e.name, (e) => readOf((e.file || e).name, e.size, e.name)))
      : roots;
    for (const e of rootList) {
      if (e.type === 'folder') treeFolderHTML(e, e.node, 0, out);
      else out.push(treeRootFileHTML(e));
    }
    list.innerHTML = out.join('');
    list.scrollTop = keepScroll;
    hydrateCovers(list);
    finishSidebar();
    /* Read expanded folders that are not loaded yet (after a reload, or when the open item changed while a folder
       was still loading), then show their files. */
    const pending = [];
    const collectOpen = (entry, node) => {
      if (!entry || !node) return;
      if (!state.expanded.has(keyFolder(entry.id, node.relPath))) return;
      if (!node.loaded) {
        if (!node.loading || node.loadPromise) pending.push({ entry: entry, node: node });
        return;
      }
      for (const d of node.dirs || []) collectOpen(entry, d);
    };
    for (const e of roots) {
      if (e.type === 'folder') collectOpen(e, e.node);
    }
    pending.forEach((x) => {
      loadFolderNode(x.node).then(() => {
        if (state.treeBusy || !state.entries.some((e) => e.id === x.entry.id && !e.hidden)) return;
        renderSidebar();
        const cur = activeEntry();
        if (cur && cur.type === 'folder' && cur.id === x.entry.id && (cur.openPath || '') === (x.node.relPath || '')) renderMain();
      });
    });
  }

  /* ---------- overview ---------- */
  function entNote(h) {
    if (h >= 7.5) return 'high: looks compressed, encrypted or already packed';
    if (h >= 5) return 'mixed data';
    if (h >= 2) return 'mostly readable text or simple data';
    return 'low: plain or repetitive data';
  }
  function nameCheckText(v) {
    if (v.nameMatches === true) return 'Agrees with the bytes';
    if (v.nameMatches === false) return 'Does not agree with the bytes' + (v.ext ? ' — the bytes say .' + v.ext : '');
    return v.nameExt ? 'Extension gives no clue' : 'No extension in the name';
  }
  function firstHex(b, n) {
    let s = '';
    for (let i = 0; i < Math.min(b.length, n); i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16).toUpperCase() + ' ';
    return s.trim() + (b.length > n ? ' …' : '');
  }
  function dlRow(label, valueHtml, extra) {
    return '<div class="fc-row' + (extra ? ' ' + extra : '') + '"><dt>' + esc(label) + '</dt><dd>' + valueHtml + '</dd></div>';
  }
  function copyBtn(text) {
    return ' <button class="fc-mini" data-action="copy" data-copy="' + esc(text) + '" title="Copy">Copy</button>';
  }
  /* English name of a file: the English-letters name always, and "Try an English name" for English words with the chosen engine. */
  function englishNameHTML(entry) {
    if (!Names || typeof Names.cleanName !== 'function') return '';
    const nm = baseFileName(entry.name);
    const clean = Names.cleanName(nm);
    const same = clean === nm;
    const lang = Names.langOf ? Names.langOf(nm) : (Names.scriptOf ? Names.scriptOf(nm) : '');
    const st = state.enName && state.enName[entry.id];
    let html = '<b class="fc-en-letters">' + esc(clean) + '</b>' + (same ? '' : copyBtn(clean));
    if (!lang) html += ' <span class="fc-dim">— ' + (same ? 'already English letters' : 'already English words') + '</span>';
    if (typeof Names.englishName !== 'function') return html;
    const ready = typeof Names.canTranslate === 'function' && Names.canTranslate();
    const eng = (ready && Names.engineLabel) ? Names.engineLabel() : '';
    const browserEngine = !!(Names.engineIsBrowser && Names.engineIsBrowser());
    if (st && st.busy) return html + '<div class="fc-en-row"><span class="fc-dim">' + esc(st.status || ('Trying an English name with ' + (st.engine || 'the English engine') + '…')) + '</span></div>';
    if (st && st.text) return html + '<div class="fc-en-row"><b>' + esc(st.text) + '</b>' + copyBtn(st.text) + ' <span class="fc-dim">— English words from ' + esc(st.engine || 'the engine') + '</span>' + (st.text !== nm ? ' <button class="fc-mini" type="button" data-action="en-name-rename" data-id="' + entry.id + '" title="Rename this item in Case files. Size, type, hash and other facts stay the same.">Rename in Case files</button>' : ' <span class="fc-dim">— now the file name</span>') + ' <button class="fc-mini" type="button" data-action="en-name-try" data-id="' + entry.id + '">Try again</button></div>';
    const tip = lang
      ? 'Turn the name into English words with ' + eng + (browserEngine ? ' (the built-in model, or a free web translator if the built-in model does not start)' : '') + '. Only the name goes to the engine.'
      : 'Ask ' + (eng || 'the English engine') + ' to translate the name even though it looks English, with auto-detect. Only the name goes to the engine.';
    const hint = lang
      ? 'English words with ' + esc(eng) + (browserEngine ? ' (the free web translator as backup)' : '') + '. Only the name is sent.'
      : 'Looks like English. Press the button to turn it into English words anyway (auto-detect' + (browserEngine ? ' with the free web translator' : '') + '). Only the name is sent.';
    html += '<div class="fc-en-row">' + (st && st.err ? '<span class="fc-mis">' + esc(st.err) + '</span> ' : '') +
      '<button class="fc-mini" type="button" data-action="en-name-try" data-id="' + entry.id + '" title="' + esc(ready ? tip : 'No English engine yet. Opens Language AI… to pick one.') + '">Try an English name</button>' +
      (ready ? ' <span class="fc-dim">' + hint + '</span>' : ' <span class="fc-dim">Needs an engine: press the button to open Language AI….</span>') + '</div>';
    return html;
  }
  async function tryEnglishName(entry, fresh) {
    if (!entry) return;
    if (!Names || typeof Names.englishName !== 'function') { toast('Name tools are not loaded. Reload the page and try again.'); return; }
    if (typeof Names.canTranslate === 'function' && !Names.canTranslate()) {
      toast('No English engine yet. Pick one in Language AI…, then press Try an English name again.');
      const ab = $('fc-ai-btn');
      if (ab) ab.click();
      return;
    }
    const nm = baseFileName(entry.name);
    const eng = Names.engineLabel ? Names.engineLabel() : '';
    const force = !(Names.langOf && Names.langOf(nm));
    state.enName[entry.id] = { busy: true, engine: eng, status: '' };
    renderMain();
    let last = 0;
    try {
      const res = await Names.englishName(nm, (t) => {
        const st = state.enName && state.enName[entry.id];
        if (!st) return;
        st.status = String(t || '');
        const now = Date.now();
        if (now - last > 250) { last = now; const a = activeEntry(); if (a && a.id === entry.id) renderMain(); }
      }, { force: force, fresh: !!fresh });
      const used = (typeof Names.lastEngine === 'function' && Names.lastEngine()) || eng;
      state.enName[entry.id] = { text: res, engine: used };
      toast('English name: ' + res);
    } catch (e) {
      state.enName[entry.id] = { err: (e && e.message) || String(e) };
      toast('Could not get an English name: ' + state.enName[entry.id].err);
    }
    const cur = activeEntry();
    if (cur && cur.id === entry.id) renderMain();
  }
  /* Folder path on this computer: lets Full path show the real folder of files added by name only. */
  function openBasePathDialog() {
    const cur = baseFolderPath();
    const save = (val) => {
      const v = String(val || '').trim().replace(/[\\/]+$/, '');
      try { if (v) localStorage.setItem(BASE_PATH_KEY, v); else localStorage.removeItem(BASE_PATH_KEY); } catch (e) { /* ignore */ }
      closeDialog();
      toast(v ? 'Folder path saved. Full path now starts with ' + v + '.' : 'Folder path cleared. Full path shows the file name only.');
      const a = activeEntry();
      if (a) renderMain();
    };
    const cfg = {
      title: 'Folder path on this computer',
      sub: 'The browser does not tell FileCraft the folder of files you add by name. Type the folder here and Full path shows it, for example \\\\fileserver\\folder\\folder or C:\\Users\\You\\Downloads.',
      html: '<label class="fc-base-lab">Folder path<input type="text" id="fc-base-input" maxlength="400" placeholder="\\\\fileserver\\folder\\folder" autocomplete="off" spellcheck="false" value="' + esc(cur) + '"></label>' +
        '<p class="fc-lib-hint">Saved in this browser only. Files opened from the File library show their own full path. Leave the box empty to clear it.</p>',
      msg: '',
      buttons: [
        { label: 'Cancel', act: closeDialog },
        { label: 'Clear', act: () => save('') },
        { label: 'Save', primary: true, act: () => { const el = $('fc-base-input'); save(el ? el.value : ''); } },
      ],
    };
    openDialog(cfg);
    setTimeout(() => {
      const el = $('fc-base-input');
      if (!el) return;
      try { el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); } catch (e) { /* ignore */ }
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(el.value); } });
    }, 40);
  }
  /* ---------- album check: tags, name guesses, online release lookup ---------- */
  const ALBUM_EXTS = /\.(mp3|flac|m4a|m4b|m4p|aac|ogg|oga|opus|wav|wma|aiff?|alac|ape|wv|mpc|dsf|dff|mid|midi|mka|tak|tta|ofr|spx)$/i;
  function albumTagsOf(entry) {
    const A = window.FileCraftAlbums;
    if (!A || !entry) return {};
    if (entry._albumTags !== undefined) return entry._albumTags;
    const b = entry.bytes || entry.head || EMPTY_BYTES;
    let tags = {};
    if (b && b.length) { try { tags = A.parseTags(b); } catch (e) { tags = {}; } }
    entry._albumTags = tags;
    return tags;
  }
  function albumLocalHints(entry) {
    const A = window.FileCraftAlbums;
    if (!A || !entry) return { sources: {} };
    const full = fullPathOf(entry);
    const folder = A.folderHint(full && full !== entry.name ? full : entry.name);
    return A.guessHints({ name: entry.name, folder: folder, tags: albumTagsOf(entry) });
  }
  function albumQueryText(h) {
    const x = h || {};
    return [x.artist, x.album || x.title].filter(Boolean).join(' ').trim();
  }
  function albumQueryFor(h) {
    const x = h || {};
    return { artist: x.artist || x.altArtist || '', album: x.album || '', title: x.album ? '' : (x.title || ''), type: x.type || '' };
  }
  function albumQueryForText(h, text) {
    const t = String(text || '').trim();
    if (!t) return albumQueryFor(h);
    const x = h || {}, type = x.type || '';
    if (t === albumQueryText(x) || t === [x.artist, x.album || x.title].filter(Boolean).join(' ')) return albumQueryFor(x);
    const dash = t.split(/\s+-\s+/);
    if (dash.length === 2 && dash[0].trim() && dash[1].trim()) return { artist: dash[0].trim(), album: dash[1].trim(), type: type };
    return { text: t, type: type };
  }
  /* English meaning of the original album, artist and title with the FileCraft name translator. */
  function albumTranslatable(h) {
    const N = window.FileCraftNames;
    if (!N || typeof N.langOf !== 'function' || typeof N.translateText !== 'function') return false;
    const x = h || {};
    return [x.album, x.artist, x.albumArtist, x.title].some((v) => v && N.langOf(v));
  }
  async function albumEnglishFor(h) {
    const N = window.FileCraftNames;
    if (!N || typeof N.translateText !== 'function') throw new Error('Name tools are not loaded. Reload the page and try again.');
    const x = h || {}, en = {};
    let firstErr = '';
    const items = [['album', x.album], ['artist', x.artist], ['albumArtist', x.albumArtist && x.albumArtist !== x.artist ? x.albumArtist : ''], ['label', x.label], ['title', x.title]];
    for (const kv of items) {
      const v = String(kv[1] == null ? '' : kv[1]).replace(/\s+/g, ' ').trim();
      if (!v) continue;
      if (typeof N.langOf === 'function' && !N.langOf(v)) continue;
      try {
        const out = String((await N.translateText(v)) || '').replace(/\s+/g, ' ').trim();
        if (out && out.toLowerCase() !== v.toLowerCase()) en[kv[0]] = out;
      } catch (e) { if (!firstErr) firstErr = (e && e.message) || String(e); }
    }
    if (!Object.keys(en).length && firstErr) throw new Error(firstErr);
    return en;
  }
  function albumEnglishText(en) {
    const e = en || {};
    return [['Album', e.album], ['Artist', e.albumArtist || e.artist], ['Label', e.label], ['Title', e.title]].filter((p) => p[1]).map((p) => p[0] + ': ' + p[1]).join(' · ');
  }
  /* English words edited by the user, kept per original folder or file name, and the edit fields. */
  const ALBUM_EN_KEY = 'fc.albumEn.v1';
  const ALBUM_EN_WORDS_KEY = 'fc.albumEn.words.v1';
  function albumEnSavedAll() { try { const raw = localStorage.getItem(ALBUM_EN_KEY); const o = raw ? JSON.parse(raw) : null; return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
  function albumEnSaved(name) { const o = albumEnSavedAll()[String(name || '')]; return o && typeof o === 'object' && Object.keys(o).length ? o : null; }
  /* Shared English words: one English word list for each original text (for example 好弼 → Kohitsuji), used by every
     folder and track with that same original text. */
  function albumEnWordsAll() { try { const raw = localStorage.getItem(ALBUM_EN_WORDS_KEY); const o = raw ? JSON.parse(raw) : null; return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
  function albumEnWord(text) { const w = albumEnWordsAll()[String(text || '')]; return typeof w === 'string' && w.trim() ? w.trim() : ''; }
  function albumEnWordStore(orig, enText) {
    const k = String(orig || '').replace(/\s+/g, ' ').trim();
    if (!k) return;
    const all = albumEnWordsAll(), v = String(enText == null ? '' : enText).replace(/\s+/g, ' ').trim();
    if (v) all[k] = v; else delete all[k];
    try { localStorage.setItem(ALBUM_EN_WORDS_KEY, JSON.stringify(all)); } catch (e) { /* ignore */ }
  }
  function albumOriginalFor(g, field) {
    const x = g || {};
    if (field === 'album') return x.album || '';
    if (field === 'artist') return x.artist || x.albumArtist || '';
    if (field === 'label') return x.label || '';
    if (field === 'title') return x.title || '';
    return '';
  }
  function albumEnApplyWords(g, en) {
    const x = g || {}, out = en || {};
    [['album', x.album], ['artist', x.artist], ['albumArtist', x.albumArtist], ['label', x.label], ['title', x.title]].forEach((p) => {
      if (!p[1]) return;
      const w = albumEnWord(p[1]);
      if (w) out[p[0]] = w;
    });
    return out;
  }
  /* English for one row: translator words, then the shared words for its original texts, then an old per-name edit. */
  function albumEnMerge(en, name, g) {
    const out = Object.assign({}, en || {});
    if (g) albumEnApplyWords(g, out);
    const s = albumEnSaved(name);
    if (s) Object.keys(s).forEach((k) => { if (!out[k]) out[k] = s[k]; });
    Object.keys(out).forEach((k) => { if (!String(out[k] == null ? '' : out[k]).trim()) delete out[k]; });
    return Object.keys(out).length ? out : null;
  }
  function albumEnStore(name, en) {
    if (!name) return;
    const all = albumEnSavedAll(), clean = {};
    ['album', 'artist', 'albumArtist', 'label', 'title'].forEach((k) => { const v = String((en && en[k]) || '').replace(/\s+/g, ' ').trim(); if (v) clean[k] = v; });
    if (Object.keys(clean).length) all[name] = clean; else delete all[name];
    try { localStorage.setItem(ALBUM_EN_KEY, JSON.stringify(all)); } catch (e) { /* ignore */ }
  }
  function setAlbumEnField(en, field, value) {
    const v = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    if (!v) { delete en[field]; if (field === 'artist') delete en.albumArtist; return; }
    en[field] = v;
    if (field === 'artist') en.albumArtist = v;
  }
  function albumEnInputsHTML(g, en, attrs) {
    const x = g || {}, e = en || {}, fields = [];
    if (x.album) fields.push(['album', 'Album']);
    if (x.artist || x.albumArtist) fields.push(['artist', 'Artist']);
    if (x.label) fields.push(['label', 'Label']);
    if (x.title) fields.push(['title', 'Title']);
    if (!fields.length) return '';
    return '<div class="fc-album-en-edit">' + fields.map((f) => {
      const v = f[0] === 'artist' ? (e.albumArtist || e.artist || '') : (e[f[0]] || '');
      return '<label>' + f[1] + ' <input type="text" ' + attrs + ' data-field="' + f[0] + '" value="' + esc(v) + '" placeholder="English ' + f[1].toLowerCase() + '" autocomplete="off" spellcheck="false"></label>';
    }).join('') + '</div>';
  }
  function albumCandRank(A, eh, c) { const cmp = A.compare(eh, c); return cmp.label === 'Matches' ? 2 : (cmp.state === 'match' ? 1 : 0); }
  /* Key for one lookup result: source plus id (or title, artist and year when a source has no id). */
  function albumCandKey(c) { const x = c || {}; return (x.source || '') + '|' + (x.id || [x.title || '', x.artist || '', x.year || ''].join('|')); }
  function albumPickFind(res, key) { if (!res || !res.candidates || !key) return null; return res.candidates.find((c) => albumCandKey(c) === key) || null; }
  function albumPickLabel(c) { return c ? [c.source, c.artist, c.title, c.year].filter(Boolean).join(' · ') : ''; }
  /* Hints from a picked result: the result gives the album, the album artist, the label, the record number, the year and
     the release type. The local track title and track number stay. */
  function albumPickHints(hints, c) {
    if (!c) return hints;
    const out = Object.assign({}, hints || {});
    if (c.title) out.album = c.title;
    if (c.artist) { out.artist = c.artist; out.albumArtist = c.artist; }
    if (c.label) out.label = c.label;
    if (c.catno) out.catno = c.catno;
    if (c.year) out.year = c.year;
    if (c.type) out.type = c.type;
    if (c.tracks) out.tracks = c.tracks;
    return out;
  }
  /* Put a picked result into an Album names dialog item. The item guess keeps a copy of the first guess so a new
     lookup starts from the local names again. */
  function albumPickToGuess(it, c) {
    const A = window.FileCraftAlbums;
    if (!A || !it || !c) return;
    const g0 = it.guess || (it.kind === 'folder' ? A.parseName(it.name, { folder: true }) : {});
    if (!it.guessBase) it.guessBase = Object.assign({}, g0);
    const g = Object.assign({}, it.guessBase);
    if (c.title) g.album = c.title;
    if (c.artist) { g.artist = c.artist; g.albumArtist = c.artist; }
    if (c.label) g.label = c.label;
    if (c.catno) g.catno = c.catno;
    if (c.year) g.year = c.year;
    if (c.type) g.type = c.type;
    if (c.tracks) g.tracks = c.tracks;
    it.guess = g;
    it.pick = albumCandKey(c);
    it.pickLabel = albumPickLabel(c);
  }
  function applyAlbumEntryEnglish(input) {
    const A = window.FileCraftAlbums;
    const entry = state.entries.find((x) => x.id === (Number(input.dataset.id) || 0));
    if (!A || !entry) return;
    const hints = albumLocalHints(entry), prev = state.albums[entry.id] || {};
    const en = Object.assign({}, prev.en || {});
    setAlbumEnField(en, input.dataset.field, input.value);
    const orig = albumOriginalFor(hints, input.dataset.field);
    if (orig) albumEnWordStore(orig, String(input.value == null ? '' : input.value).replace(/\s+/g, ' ').trim());
    const oldDefault = albumQueryText(A.withEnglish(hints, prev.en || null));
    const next = Object.assign({}, prev, { en: albumEnMerge(en, entry.name, hints), error: '' });
    if (!prev.query || prev.query === oldDefault) next.query = albumQueryText(A.withEnglish(hints, next.en));
    state.albums[entry.id] = next;
    albumEnStore(entry.name, next.en);
    refreshAlbumCard(entry);
  }
  function albumFolderApplyWords() {
    const ctx = state.albumFolder;
    if (!ctx) return;
    ctx.items.forEach((it) => {
      const g = it.guess || (it.kind === 'folder' ? window.FileCraftAlbums.parseName(it.name, { folder: true }) : {});
      it.en = albumEnMerge(it.en, it.name, g);
    });
  }
  function applyAlbumFolderEnglish(input) {
    const ctx = state.albumFolder;
    if (!ctx || !state.dialog || state.dialog !== ctx.cfg) return;
    const it = ctx.items[Number(input.dataset.index)];
    if (!it) return;
    const g = it.guess || (it.kind === 'folder' ? window.FileCraftAlbums.parseName(it.name, { folder: true }) : {});
    setAlbumEnField(it.en || (it.en = {}), input.dataset.field, input.value);
    const orig = albumOriginalFor(g, input.dataset.field);
    if (orig) albumEnWordStore(orig, String(input.value == null ? '' : input.value).replace(/\s+/g, ' ').trim());
    it.enErr = '';
    albumFolderApplyWords();
    albumEnStore(it.name, it.en);
    syncAlbumFolderDialog();
  }
  /* ---------- album lookup sources: MusicBrainz, iTunes, Discogs and web search links ---------- */
  const ALBUM_SOURCE_KEY = 'fc.albumSource.v1';
  const ALBUM_DISCOGS_KEY = 'fc.discogsToken.v1';
  const ALBUM_SOURCES = ['all', 'auto', 'musicbrainz', 'itunes', 'discogs'];
  function albumSource() { try { const v = localStorage.getItem(ALBUM_SOURCE_KEY) || 'all'; return ALBUM_SOURCES.indexOf(v) >= 0 ? v : 'all'; } catch (e) { return 'all'; } }
  function albumSourceSet(v) { try { localStorage.setItem(ALBUM_SOURCE_KEY, ALBUM_SOURCES.indexOf(v) >= 0 ? v : 'all'); } catch (e) { /* ignore */ } }
  function albumDiscogsToken() { try { return localStorage.getItem(ALBUM_DISCOGS_KEY) || ''; } catch (e) { return ''; } }
  function albumDiscogsTokenSet(v) { const t = String(v == null ? '' : v).trim(); try { if (t) localStorage.setItem(ALBUM_DISCOGS_KEY, t); else localStorage.removeItem(ALBUM_DISCOGS_KEY); } catch (e) { /* ignore */ } }
  let discogsTokenMsg = '';
  function albumTokenMsgHTML() { return discogsTokenMsg ? ' <span class="fc-dim fc-token-note" id="fc-discogs-token-note">' + esc(discogsTokenMsg) + '</span>' : ''; }
  function albumLookupOpts(onRetry) { return { source: albumSource(), discogsToken: albumDiscogsToken(), onRetry: onRetry }; }
  /* Text while a source is busy and FileCraft waits to try again (countdown from the retry callback). */
  function retryText(info) { const A = window.FileCraftAlbums; return A && typeof A.retryNote === 'function' ? A.retryNote(info) : ''; }
  function msText(ms) { const n = Math.max(0, Number(ms) || 0); const s = Math.round(n / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function refreshAlbumSourceUI() {
    syncAlbumFolderDialog();
    const ae = activeEntry();
    if (ae && ae.type !== 'folder') refreshAlbumCard(ae);
  }
  function albumSourceBarHTML() {
    const src = albumSource(), tok = albumDiscogsToken();
    let out = '<div class="fc-album-srcbar"><label for="fc-album-source">Source</label><select id="fc-album-source" title="Which album databases Look up searches. All sources searches MusicBrainz, iTunes and Discogs together.">' +
      [['all', 'All sources (MusicBrainz, iTunes, Discogs)'], ['musicbrainz', 'MusicBrainz'], ['itunes', 'iTunes'], ['discogs', 'Discogs (needs a token)'], ['auto', 'MusicBrainz, then iTunes']]
        .map((o) => '<option value="' + o[0] + '"' + (src === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>';
    const testBtn = '<button class="btn sm" type="button" data-action="album-discogs-test"' + (tok ? '' : ' disabled') + ' title="Send one small test request to Discogs to check the token">Test token</button>';
    const forgetBtn = '<button class="btn sm" type="button" data-action="album-discogs-forget"' + (tok ? '' : ' disabled') + ' title="Remove the saved Discogs token from this browser">Forget token</button>';
    if (src === 'discogs') {
      out += '<label for="fc-discogs-token">Discogs token</label><input id="fc-discogs-token" type="password" value="' + esc(tok) + '" placeholder="Paste your personal token" autocomplete="off" spellcheck="false">' +
        '<button class="btn sm" type="button" data-action="album-discogs-save">Save token</button>' + testBtn + forgetBtn +
        '<span class="fc-dim">Free token: Discogs → Settings → Developers → Generate new token. Saved in this browser only' + (tok ? ' (token saved).' : '.') + '</span>' + albumTokenMsgHTML();
    } else {
      out += '<span class="fc-dim">' + (src === 'all' ? 'All sources searches MusicBrainz, iTunes and Discogs together and then asks which result to use. Discogs needs your free personal token' + (tok ? ' (token saved).' : ' — pick Discogs in Source to paste it; until then Discogs is skipped.') + ' ' : '') + 'Amazon, AllMusic, Discogs, freedb and MusicBrainz links are on each row.</span>';
      if (tok) out += ' <button class="fc-mini" type="button" data-action="album-discogs-test" title="Send one small test request to Discogs to check the token">Test token</button> <button class="fc-mini" type="button" data-action="album-discogs-forget" title="Remove the saved Discogs token from this browser">Forget token</button>';
      out += albumTokenMsgHTML();
    }
    out += '</div>';
    return out;
  }
  function albumSearchLinksHTML(eh) {
    const A = window.FileCraftAlbums;
    if (!A) return '';
    const x = eh || {};
    const text = [x.artist || x.altArtist || '', x.album || x.title || ''].filter(Boolean).join(' ');
    if (!text) return '';
    const links = A.webSearchLinks(text);
    return '<div class="fc-album-weblinks"><span class="fc-dim">Search on the web:</span> ' + links.map((l) => '<a class="fc-mini fc-album-link" href="' + esc(l.url) + '" target="_blank" rel="noopener" title="' + esc('Open a search for "' + text + '" on ' + l.label + ' in a new tab') + '">' + esc(l.label) + '</a>').join(' ') + '</div>';
  }
  function albumCandidateHTML(A, hints, c, best, en, idx, picked) {
    const eh = A.withEnglish(hints, en);
    const cmp = A.compare(eh, c);
    const g = eh;
    const cType = A.releaseTypeOf(c);
    const albumName = A.formatAlbumName({ label: c.label, album: c.title, artist: c.artist, catno: c.catno, year: c.year, type: cType });
    const hasTrack = Boolean((hints && (hints.track || hints.title)));
    const trackName = hasTrack ? A.formatTrackName({ track: hints.track, tracks: c.tracks, album: c.title, albumArtist: c.artist, catno: c.catno, year: c.year, title: hints.title, titleEn: en && en.title, version: hints.version, type: cType }) : '';
    const fullMatch = cmp.state === 'match' && cmp.label === 'Matches';
    const pillCls = cmp.state === 'differ' ? 'bad' : (fullMatch ? 'ok' : (cmp.state === 'match' ? 'warn' : 'dim'));
    const pillTxt = (best && fullMatch) ? 'Best match' : cmp.label;
    const meta = [];
    if (c.type) meta.push(c.type);
    if (c.tracks) meta.push(c.tracks + ' track' + (c.tracks === 1 ? '' : 's'));
    if (c.formats) meta.push(c.formats);
    if (c.label) meta.push(c.label);
    if (c.catno) meta.push('Cat ' + c.catno);
    if (c.country) meta.push(c.country);
    if (c.score) meta.push('score ' + c.score);
    const diffs = cmp.diffs.map((f) => f.label.toLowerCase() + ': ' + f.local + ' → ' + f.remote).join('; ');
    const srcName = c.source || '';
    const cover = srcName === 'Discogs' ? (c.thumb || '') : A.webCoverUrl(c, 250);
    const dgId = (srcName === 'Discogs' && /^discogs-\d+$/.test(String(c.id || ''))) ? String(c.id).slice(8) : '';
    const mbId = (srcName === 'MusicBrainz' && /^[0-9a-f-]{36}$/i.test(String(c.id || ''))) ? String(c.id) : '';
    return '<div class="fc-album-cand' + (fullMatch ? ' ok' : '') + '">' +
      (cover ? '<img class="fc-cover" src="' + esc(cover) + '" alt="" loading="lazy" decoding="async" title="Cover from ' + (srcName === 'Discogs' ? 'Discogs' : (srcName === 'iTunes' ? 'iTunes' : 'the Cover Art Archive')) + '">' : '') +
      '<div class="fc-album-cand-in">' +
      '<div class="fc-album-cand-head"><span class="fc-pill dim" title="Result from ' + esc(c.source || '?') + '">' + esc(c.source || '?') + '</span> <strong>' + esc(albumName) + '</strong> <span class="fc-pill ' + pillCls + '">' + esc(pillTxt) + '</span>' +
      (diffs ? ' <span class="fc-dim">— ' + esc(diffs) + '</span>' : '') + '</div>' +
      (trackName ? '<div class="fc-album-track"><span class="fc-dim">Track name:</span> <strong>' + esc(trackName) + '</strong></div>' : '') +
      '<div class="fc-album-meta">' + esc(meta.join(' · ') || c.source) + '</div>' +
      '<div class="fc-album-cand-acts">' + (picked ? '<span class="fc-pill ok">In use</span> ' : '<button class="fc-mini" type="button" data-action="album-pick" data-key="' + esc(albumCandKey(c)) + '" data-index="' + (idx === undefined ? -1 : idx) + '" title="Use this result for the album name and the track name">Use this result</button> ') + '<button class="fc-mini" type="button" data-action="copy" data-copy="' + esc(albumName) + '">Copy album name</button>' +
      (trackName ? ' <button class="fc-mini" type="button" data-action="copy" data-copy="' + esc(trackName) + '">Copy track name</button>' : '') +
      (c.url ? ' <a class="fc-mini fc-album-link" href="' + esc(c.url) + '" target="_blank" rel="noopener">Open on ' + esc(c.source) + '</a>' : '') +
      (idx !== undefined && c.source === 'MusicBrainz' && /^[0-9a-f-]{36}$/i.test(String(c.id || '')) ? ' <button class="fc-mini" type="button" data-action="album-cover-pick" data-index="' + idx + '" data-mbid="' + esc(c.id) + '" title="Pick the album cover from the Cover Art Archive (front, back, booklet) and write it into every audio file of this folder">Album cover…</button>' : '') +
      (idx !== undefined && dgId ? ' <button class="fc-mini" type="button" data-action="album-cover-pick" data-index="' + idx + '" data-source="discogs" data-release="' + esc(dgId) + '" title="Pick the album cover from Discogs (primary and other images) and write it into every audio file of this folder">Discogs cover…</button>' : '') +
      (dgId ? ' <button class="fc-mini" type="button" data-action="album-discogs-details" data-release="' + esc(dgId) + '" title="Show the release details from Discogs: labels, catalog number, format, country, genres, styles, notes and tracklist">Details…</button>' : '') +
      (mbId ? ' <button class="fc-mini" type="button" data-action="album-mb-details" data-mbid="' + esc(mbId) + '" title="Show the release details from MusicBrainz: label, catalog number, country, date, genres and tracklist">Details…</button>' : '') + '</div></div></div>';
  }
  function albumResultsHTML(A, hints, st, enIn) {
    if (!st) return '';
    if (st.busy) return '<p class="fc-dim" id="fc-album-busy">' + esc(st.retry || 'Looking up the album…') + '</p>';
    if (st.error) return '<div class="fc-album-err">' + esc(st.error) + '</div>';
    const res = st.res;
    if (!res) return '';
    if (!res.candidates || !res.candidates.length) return '<p class="fc-dim">' + esc(res.note || 'No album was found. Try a different search text.') + '</p>';
    const en = enIn !== undefined ? enIn : (st.en || null);
    const pickedCand = st.pickCand || albumPickFind(res, st.pick || '');
    const eh = A.withEnglish(hints, en);
    const list = res.candidates.slice().sort((a, b) => albumCandRank(A, eh, b) - albumCandRank(A, eh, a) || (b.score || 0) - (a.score || 0));
    let out = '<p class="fc-dim">' + list.length + ' result' + (list.length === 1 ? '' : 's') + ' from ' + esc(res.source) + ' for <b>' + esc(st.query || res.query || '') + '</b>. ' + (pickedCand ? 'Using <b>' + esc(albumPickLabel(pickedCand)) + '</b>.' : 'Select <b>Use this result</b> to pick the album name and track name.') + '</p>';
    if (res.note) out += '<p class="fc-album-note">' + esc(res.note) + '</p>';
    list.forEach((c, i) => { out += albumCandidateHTML(A, hints, c, !pickedCand && i === 0, en, undefined, !!pickedCand && albumCandKey(c) === albumCandKey(pickedCand)); });
    return out;
  }
  function albumCardHTML(entry) {
    const A = window.FileCraftAlbums, v = entry.verdict || {};
    if (!A || v.kind !== 'audio') return '';
    const tags = albumTagsOf(entry), hints = albumLocalHints(entry);
    const st = state.albums[entry.id] || null;
    const en = albumEnMerge(st && st.en, entry.name, hints);
    const pickedCand = st && st.res ? (st.pickCand || albumPickFind(st.res, st.pick || '')) : null;
    const eh = A.withEnglish(albumPickHints(hints, pickedCand), en);
    const qDefault = st && st.query ? st.query : albumQueryText(eh);
    const tagKeys = [['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['albumArtist', 'Album artist'], ['year', 'Year'], ['track', 'Track'], ['disc', 'Disc'], ['label', 'Label'], ['catno', 'Record number'], ['copyright', 'Copyright'], ['genre', 'Genre'], ['comment', 'Comment'], ['composer', 'Composer'], ['bpm', 'BPM']];
    let out = '<section class="fc-card fc-album" id="fc-album-card"><h3>Album check</h3><dl class="fc-facts">';
    let anyTag = false;
    for (const kv of tagKeys) { if (tags[kv[0]]) { anyTag = true; out += dlRow(kv[1] + ' tag', esc(tags[kv[0]])); } }
    if (!anyTag) out += dlRow('Tags', '<span class="fc-dim">No audio tags found in this file.</span>');
    const src = (k) => (hints.sources && hints.sources[k] ? ' <span class="fc-dim">— from the ' + esc(hints.sources[k]) + '</span>' : '');
    if (hints.artist) out += dlRow('Artist used', esc(hints.artist) + src('artist') + (hints.altArtist && hints.altArtist !== hints.artist ? ' <span class="fc-dim">(' + esc(hints.altArtist) + ')</span>' : ''));
    if (hints.album) out += dlRow('Album used', esc(hints.album) + src('album'));
    if (hints.label) out += dlRow('Label used', esc(hints.label) + src('label'));
    if (hints.catno) out += dlRow('Record number used', esc(hints.catno) + src('catno'));
    if (hints.title) out += dlRow('Title used', esc(hints.title) + (hints.version ? ' <span class="fc-dim">· ' + esc(hints.version) + '</span>' : '') + src('title'));
    if (hints.year) out += dlRow('Year used', esc(hints.year) + src('year'));
    if (hints.track) out += dlRow('Track', esc(hints.track) + (hints.disc ? ' <span class="fc-dim">· disc ' + esc(hints.disc) + '</span>' : ''));
    const enText = albumEnglishText(en);
    if (enText) out += dlRow('English meaning', esc(enText) + ' <span class="fc-dim">— added in brackets to the names below</span>');
    if (en || albumTranslatable(hints)) {
      const enInputs = albumEnInputsHTML(hints, en, 'data-album-en="entry" data-id="' + entry.id + '"');
      if (enInputs) out += dlRow('Edit English', enInputs + '<div class="fc-dim fc-album-en-hint">Change the English words to change the names and the lookup. A word is used for every name with the same original text.</div>');
    }
    const albumArtist = eh.albumArtist || eh.artist;
    const artistEn = en && (en.albumArtist || en.artist);
    const albumName = A.formatAlbumName({ label: eh.label, labelEn: en && en.label, album: eh.album, albumEn: en && en.album, artist: albumArtist, artistEn: artistEn, catno: eh.catno, year: eh.year });
    if (albumName) out += dlRow('Album name', '<strong>' + esc(albumName) + '</strong>' + copyBtn(albumName));
    const trackName = A.formatTrackName({ track: eh.track, album: eh.album, albumEn: en && en.album, albumArtist: albumArtist, artistEn: artistEn, catno: eh.catno, year: eh.year, title: eh.title, titleEn: en && en.title, version: eh.version });
    if (trackName) out += dlRow('Track name', '<strong>' + esc(trackName) + '</strong>' + copyBtn(trackName));
    out += '</dl>';
    out += '<p class="fc-note">Only the search text goes to the album databases (MusicBrainz, iTunes and Discogs with All sources). The file itself is not uploaded. The English meaning uses the name translator; only the name text is sent. Web search links open a search page in a new tab.</p>';
    const canEn = albumTranslatable(hints);
    const enBusy = !!(st && st.enBusy);
    out += '<div class="fc-album-bar"><label for="fc-album-q">Search</label><input type="text" id="fc-album-q" value="' + esc(qDefault) + '" placeholder="Artist and album" autocomplete="off">' +
      '<button class="btn sm primary" type="button" data-action="album-lookup" data-id="' + entry.id + '"' + ((st && st.busy) || enBusy ? ' disabled' : '') + '>' + (st && st.busy ? 'Looking up…' : 'Look up album') + '</button>' +
      '<button class="btn sm" type="button" data-action="album-english" data-id="' + entry.id + '"' + ((st && st.busy) || enBusy || !canEn ? ' disabled' : '') + ' title="' + (canEn ? 'Look up the English meaning of the album, artist and title with the name translator, and add it in brackets to the original name. Only the name text is sent.' : 'The album, artist and title are already in English letters.') + '">' + (enBusy ? 'Getting English…' : (en ? 'English meaning ✓' : 'English meaning')) + '</button></div>';
    out += albumSourceBarHTML();
    out += albumSearchLinksHTML(eh);
    out += '<div id="fc-album-results" class="fc-album-results">' + albumResultsHTML(A, hints, st, en) + '</div>';
    out += '</section>';
    return out;
  }
  function refreshAlbumResult(entry) {
    if (!entry || state.active !== entry.id || entry.type === 'folder' || state.tab !== 'overview') return;
    const A = window.FileCraftAlbums; if (!A) return;
    const st = state.albums[entry.id] || null;
    const box = $('fc-album-results');
    const hints = albumLocalHints(entry);
    if (box) { box.innerHTML = albumResultsHTML(A, hints, st, albumEnMerge(st && st.en, entry.name, hints)); hydrateCovers(box); }
    const btn = document.querySelector('[data-action="album-lookup"][data-id="' + entry.id + '"]');
    if (btn) { btn.disabled = !!(st && st.busy); btn.textContent = st && st.busy ? 'Looking up…' : 'Look up album'; }
  }
  function refreshAlbumCard(entry) {
    if (!entry || state.active !== entry.id || entry.type === 'folder' || state.tab !== 'overview') return;
    const card = $('fc-album-card');
    if (card) card.outerHTML = albumCardHTML(entry);
  }
  async function runAlbumEnglish(entry) {
    const A = window.FileCraftAlbums;
    if (!A || !entry) return;
    const hints = albumLocalHints(entry);
    if (!albumTranslatable(hints)) { toast('The album, artist and title are already in English letters.'); return; }
    const st0 = state.albums[entry.id] || {};
    if (st0.busy || st0.enBusy) return;
    state.albums[entry.id] = Object.assign({}, st0, { busy: false, enBusy: true, error: '' });
    refreshAlbumCard(entry);
    let en = albumEnMerge(null, entry.name, hints), err = '';
    try { const e = await albumEnglishFor(hints); const m = albumEnMerge(e, entry.name, hints); if (m) en = m; } catch (e) { err = (e && e.message) || String(e); }
    const st1 = state.albums[entry.id] || {};
    const next = Object.assign({}, st1, { busy: false, enBusy: false, en: en || st1.en || null });
    if (next.en) next.query = albumQueryText(A.withEnglish(hints, next.en));
    state.albums[entry.id] = next;
    refreshAlbumCard(entry);
    if (err) toast('Could not get the English meaning: ' + err);
    else if (next.en) toast('English meaning added in brackets to the name.');
    else toast('The translator gave no English meaning for this name.');
  }
  /* "What do you want to use?" dialog: after a lookup, list every result from every source and let the user pick one. */
  function albumPickDialogHTML(p) {
    const A = window.FileCraftAlbums;
    const hints = p.hints || {}, en = p.en || null, eh = A.withEnglish(hints, en);
    const rows = (p.res.candidates || []).map((c, ci) => ({ c: c, ci: ci }));
    rows.sort((a, b) => albumCandRank(A, eh, b.c) - albumCandRank(A, eh, a.c) || (b.c.score || 0) - (a.c.score || 0));
    let out = '<p>FileCraft found results from <b>' + esc(p.res.source || 'the album databases') + '</b>' + (p.query ? ' for <b>' + esc(p.query) + '</b>' : '') + '. Pick the result you want to use. It sets the album name, the album artist, the label, the record number, the year and the release type. The track title and track number stay as they are. Nothing on disk changes until you confirm a rename.</p>';
    if (p.res.note) out += '<p class="fc-album-note">' + esc(p.res.note) + '</p>';
    out += '<div class="fc-album-picklist">';
    rows.forEach((r, i) => {
      const c = r.c;
      const albumName = A.formatAlbumName({ label: c.label, album: c.title, artist: c.artist, catno: c.catno, year: c.year, type: A.releaseTypeOf(c) });
      const meta = [c.year, c.type, c.tracks ? c.tracks + ' track' + (c.tracks === 1 ? '' : 's') : '', c.label, c.catno ? 'Cat ' + c.catno : '', c.country].filter(Boolean).join(' · ');
      const dgId = (c.source === 'Discogs' && /^discogs-\d+$/.test(String(c.id || ''))) ? String(c.id).slice(8) : '';
      const mbId = (c.source === 'MusicBrainz' && /^[0-9a-f-]{36}$/i.test(String(c.id || ''))) ? String(c.id) : '';
      out += '<div class="fc-album-srcbar"><span><span class="fc-pill dim">' + esc(c.source || '?') + '</span> <strong>' + esc(albumName || c.title || '?') + '</strong>' + (meta ? ' <span class="fc-dim">' + esc(meta) + '</span>' : '') + '</span><button class="btn sm' + (i === 0 ? ' primary' : '') + '" type="button" data-action="album-pick-use" data-ci="' + r.ci + '">Use this result</button>' + (dgId ? ' <button class="fc-mini" type="button" data-action="album-discogs-details" data-release="' + esc(dgId) + '" data-from="pick" title="Show the release details from Discogs: labels, catalog number, format, country, genres, styles, notes and tracklist">Details…</button>' : '') + (mbId ? ' <button class="fc-mini" type="button" data-action="album-mb-details" data-mbid="' + esc(mbId) + '" data-from="pick" title="Show the release details from MusicBrainz: label, catalog number, country, date, genres and tracklist">Details…</button>' : '') + '</div>';
    });
    out += '</div>';
    return out;
  }
  function openAlbumPickDialog(p) {
    const cfg = { title: 'What do you want to use?', sub: p.sub || '', html: '', msg: '', buttons: [{ label: 'Keep the names I have', act: albumPickKeep }], wide: true };
    p.cfg = cfg;
    cfg.html = albumPickDialogHTML(p);
    state.albumPick = p;
    openDialog(cfg);
  }
  function albumPickKeep() {
    const p = state.albumPick;
    state.albumPick = null;
    if (p && typeof p.onDone === 'function') p.onDone(null);
    else closeDialog();
  }
  function albumPickUse(ci) {
    const p = state.albumPick;
    if (!p) return;
    const c = (p.res.candidates || [])[Number(ci)] || null;
    state.albumPick = null;
    if (p && typeof p.onDone === 'function') p.onDone(c);
    else closeDialog();
  }
  async function runAlbumLookup(entry, text) {
    const A = window.FileCraftAlbums;
    if (!A || !entry) return;
    const hints = albumLocalHints(entry);
    const prev = state.albums[entry.id] || {};
    if (prev.busy || prev.enBusy) return;
    const typedRaw = String(text == null ? '' : text).trim();
    const originalText = albumQueryText(hints);
    let en = albumEnMerge(prev.en, entry.name, hints);
    let typed = typedRaw;
    if (!en && albumTranslatable(hints)) {
      state.albums[entry.id] = Object.assign({}, prev, { busy: true, enBusy: false, error: '' });
      refreshAlbumCard(entry);
      try { const e = await albumEnglishFor(hints); const m = albumEnMerge(e, entry.name, hints); if (m) en = m; } catch (e2) { /* look up with the original name */ }
      if (en && (!typedRaw || typedRaw === originalText)) typed = '';
    }
    const eh = en ? A.withEnglish(hints, en) : hints;
    const q = albumQueryForText(eh, typed);
    if (!q.artist && !q.album && !q.title && typed) q.text = typed;
    if (!q.artist && !q.album && !q.title && !q.text) { state.albums[entry.id] = Object.assign({}, state.albums[entry.id] || prev, { busy: false, enBusy: false }); refreshAlbumCard(entry); toast('No artist or album text to look up. Type a search above.'); return; }
    const query = typed || albumQueryText(eh);
    state.albums[entry.id] = Object.assign({}, state.albums[entry.id] || prev, { busy: true, enBusy: false, query: query, res: (state.albums[entry.id] || prev).res || null, error: '', en: en, retry: '' });
    refreshAlbumCard(entry);
    const onRetryLookup = (info) => { const cur = state.albums[entry.id]; if (!cur || !cur.busy) return; cur.retry = retryText(info); refreshAlbumResult(entry); };
    try {
      const res = await A.lookup(q, albumLookupOpts(onRetryLookup));
      state.albums[entry.id] = { busy: false, enBusy: false, query: query, res: res, error: '', en: en };
      toast(res.source ? 'Album check: ' + res.candidates.length + ' result' + (res.candidates.length === 1 ? '' : 's') + ' from ' + res.source + '.' : 'Album check: ' + (res.note || 'no album was found.'));
      refreshAlbumCard(entry);
      if (res.candidates && res.candidates.length) {
        openAlbumPickDialog({ res: res, query: query, hints: hints, en: en, sub: 'Album check for "' + entry.name + '"', onDone: (c) => {
          const cur = state.albums[entry.id];
          if (c && cur) { cur.pick = albumCandKey(c); cur.pickCand = c; }
          closeDialog();
          refreshAlbumCard(entry);
          if (c) toast('Using ' + albumPickLabel(c) + '.');
        } });
        return;
      }
    } catch (e) {
      state.albums[entry.id] = { busy: false, enBusy: false, query: query, res: null, error: (e && e.message) || String(e), en: en };
    }
    refreshAlbumCard(entry);
  }
  /* Folder levels for the Album names dialog: what a folder is and what is under it. Saved in this browser per folder
     path inside the folder the dialog was opened on (localStorage fc.albumLevels.v1). */
  const ALBUM_LEVELS_KEY = 'fc.albumLevels.v1';
  function albumLevelsAll() { try { const raw = localStorage.getItem(ALBUM_LEVELS_KEY); const o = raw ? JSON.parse(raw) : null; return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
  function albumLevelStored(key) { const all = albumLevelsAll(), v = key ? all[key] : ''; return typeof v === 'string' && v ? v : 'auto'; }
  function albumLevelSet(key, level) {
    if (!key) return;
    const all = albumLevelsAll();
    if (!level || level === 'auto') delete all[key]; else all[key] = level;
    try { localStorage.setItem(ALBUM_LEVELS_KEY, JSON.stringify(all)); } catch (e) { /* ignore */ }
  }
  /* Your own layout folder names (Build 104): folders with one of these exact names (any case) are guessed
     Layout folder (keep), like Music or Lossless. Saved in this browser only (localStorage fc.layoutFolders.v1). */
  const LAYOUT_NAMES_KEY = 'fc.layoutFolders.v1';
  function layoutNamesAll() { try { const raw = localStorage.getItem(LAYOUT_NAMES_KEY); const A = window.FileCraftAlbums; const list = raw ? JSON.parse(raw) : []; return A && typeof A.cleanLayoutNames === 'function' ? A.cleanLayoutNames(list) : []; } catch (e) { return []; } }
  function layoutNamesWrite(list) { const A = window.FileCraftAlbums; const clean = A && typeof A.cleanLayoutNames === 'function' ? A.cleanLayoutNames(list) : []; try { localStorage.setItem(LAYOUT_NAMES_KEY, JSON.stringify(clean)); } catch (e) { /* ignore */ } return clean; }
  function layoutNameBuiltIn(name) { const A = window.FileCraftAlbums; const n = String(name || '').trim().toLowerCase(); return Boolean(n && A && Array.isArray(A.STRUCTURE_NAMES) && A.STRUCTURE_NAMES.some((x) => x.toLowerCase() === n)); }
  function albumLevelOptionsHTML(A, selected, guessed) {
    const sel = selected || 'auto';
    let out = '', open = false, group = '';
    A.LEVELS.forEach((l) => {
      if (l.group) {
        if (!open || group !== l.group) { if (open) out += '</optgroup>'; out += '<optgroup label="' + esc(l.group) + '">'; group = l.group; open = true; }
      } else if (open) { out += '</optgroup>'; open = false; group = ''; }
      const txt = l.id === 'auto' && guessed && guessed !== 'auto' ? 'Auto (guessed: ' + A.levelInfo(guessed).label + ')' : l.label;
      out += '<option value="' + esc(l.id) + '"' + (l.id === sel ? ' selected' : '') + '>' + esc(txt) + '</option>';
    });
    if (open) out += '</optgroup>';
    return out;
  }
  /* Nodes from the top folder of the entry down to this node. Level keys always use this full chain, so the Explorer
     tree and the Album names dialog share the same saved levels. */
  function levelChainNodes(entry, node) {
    const top = entry && entry.node;
    const nodes = [];
    let cur = node;
    while (cur) { nodes.unshift(cur); if (cur === top) break; cur = cur.parent; }
    return nodes;
  }
  /* Level, key and context of one folder node for an entry. */
  function levelInfoForEntry(entry, node) {
    const A = window.FileCraftAlbums;
    if (!A || !node) return null;
    const nodes = levelChainNodes(entry, node);
    const chain = nodes.map((n) => ({ name: n.name, guess: A.parseName(n.name, { folder: true }) }));
    const res = A.resolveLevels(chain, albumLevelsAll(), layoutNamesAll());
    for (let i = 0; i < res.length; i++) res[i].node = nodes[i];
    const cur = res[res.length - 1] || null;
    if (cur) cur.chain = res;
    return cur;
  }
  /* Small level chip for a folder in the Explorer tree and folder panel. Empty when no level is set or guessed. */
  function folderLevelChipHTML(entry, node) {
    const A = window.FileCraftAlbums;
    if (!A || !entry || !node) return '';
    const info = levelInfoForEntry(entry, node);
    if (!info || info.level === 'auto') return '';
    const li = A.levelInfo(info.level), set = info.stored !== 'auto';
    return '<button class="fc-lvl' + (set ? '' : ' guess') + '" type="button" data-action="folder-level" data-id="' + entry.id + '" data-path="' + esc(node.relPath || '') + '" title="' + esc('Folder level: ' + li.label + (set ? ' (set)' : ' (guessed from the name)') + '. Click to change what is in this folder.') + '">' + esc(li.short || li.label) + '</button>';
  }
  /* Dialog to set the level of one folder from the Explorer tree. */
  function folderLevelHTML(entry, node) {
    const A = window.FileCraftAlbums;
    if (!A || !entry || !node) return '';
    const info = levelInfoForEntry(entry, node);
    if (!info) return '';
    const li = A.levelInfo(info.level);
    const above = (info.chain || []).slice(0, -1).map((c) => '<b>' + esc(c.name) + '</b> <span class="fc-pill">' + esc(A.levelInfo(c.level).label) + '</span>');
    const g = A.folderGuessWithContext(info.guess || A.parseName(node.name, { folder: true }), info.above || {});
    const item = { kind: 'folder', name: node.name, guess: g, en: albumEnMerge(null, node.name, g), level: info.level, context: info.above || {} };
    const name = A.folderLevelName(item);
    const nameLab = A.isReleaseLevel(info.level) || info.level === 'auto' ? 'Album name' : (info.level === 'structure' ? 'Kept name' : (info.level === 'label' ? 'Label name' : (info.level === 'discography' ? 'Discography' : (A.isMediaLevel(info.level) ? 'Media folder' : 'Folder name'))));
    const nm = String(node.name || '').trim();
    const inCustom = layoutNamesAll().some((n) => n.toLowerCase() === nm.toLowerCase());
    const nameBtn = layoutNameBuiltIn(nm) ? '' : (inCustom
      ? '<button class="btn sm" type="button" data-action="layout-name-remove" data-name="' + esc(nm) + '" title="Folders with this exact name are guessed Layout folder (keep) because the name is in your layout folder names. Select to remove the name.">Remove name from layout names</button>'
      : '<button class="btn sm" type="button" data-action="layout-name-add" data-name="' + esc(nm) + '" title="Add this folder name to your layout folder names. Folders with this exact name are then guessed Layout folder (keep) in this browser.">Add name to layout names</button>');
    return '<div class="fc-album-levelbar"><label for="fc-dialog-level">This folder is</label>' +
      '<select id="fc-dialog-level" data-level-for="' + esc(info.key) + '" title="' + esc(li.hint) + '">' + albumLevelOptionsHTML(A, info.stored, info.guessed) + '</select>' +
      '<span class="fc-dim">— <b>' + esc(li.label) + '</b>: ' + esc(li.hint) + ' Inside: ' + esc(li.under) + '.</span></div>' +
      (above.length ? '<div class="fc-album-above"><span class="fc-dim">Above:</span> ' + above.join(' <span class="fc-dim">›</span> ') + '</div>' : '') +
      (name ? '<p class="fc-album-item-guess">' + nameLab + ': <strong>' + esc(name) + '</strong></p>' : '') +
      '<div class="fc-album-item-act"><button class="btn sm" type="button" data-action="folder-level-album" data-id="' + entry.id + '" data-path="' + esc(node.relPath || '') + '" title="Open the Album names dialog for this folder to see the folders and tracks below it.">Album names…</button>' + nameBtn +
      '<button class="btn sm" type="button" data-action="layout-names-open" data-name="' + esc(nm) + '" title="Manage your own layout folder names. Folders with one of these exact names are guessed Layout folder (keep) in this browser.">Layout folder names…</button></div>';
  }
  function syncFolderLevelDialog() {
    const fl = state.folderLevel;
    if (!fl || !state.dialog || state.dialog !== fl.cfg) return;
    const entry = state.entries.find((x) => x.id === fl.entryId);
    if (!entry) return;
    const body = $('fc-dialog-body');
    if (body) body.innerHTML = folderLevelHTML(entry, fl.node);
  }
  function openFolderLevelDialog(entry, node) {
    const A = window.FileCraftAlbums;
    if (!A || !entry || !node) return;
    const cfg = { title: 'Folder level for "' + node.name + '"', sub: 'Tell FileCraft what this folder is and what is under it. The Album names dialog uses the level for the names below.', html: '', msg: '', buttons: [{ label: 'Close', act: closeDialog }] };
    state.folderLevel = { entryId: entry.id, node: node, cfg: cfg };
    cfg.html = folderLevelHTML(entry, node);
    openDialog(cfg);
  }
  function applyFolderLevelSelect(sel) {
    const A = window.FileCraftAlbums;
    if (!A || !sel) return;
    const key = sel.dataset.levelFor || '';
    if (!key) return;
    albumLevelSet(key, String(sel.value || 'auto'));
    const fl = state.folderLevel;
    if (fl && state.dialog === fl.cfg) syncFolderLevelDialog();
    renderSidebar();
    const active = state.entries.find((x) => x.id === state.active);
    if (active && active.type === 'folder') renderMain();
  }
  function albumFolderChainNodes(ac) {
    const entry = state.entries.find((x) => x.id === ac.entryId) || null;
    return levelChainNodes(entry, ac.node);
  }
  /* Resolve the levels and context of the folder chain (entry root to the folder in view) and store them on ac. */
  function albumFolderResolve(ac) {
    const A = window.FileCraftAlbums;
    const nodes = albumFolderChainNodes(ac);
    const chain = nodes.map((n) => ({ name: n.name, guess: A.parseName(n.name, { folder: true }) }));
    const res = A.resolveLevels(chain, albumLevelsAll(), layoutNamesAll());
    for (let i = 0; i < res.length; i++) res[i].node = nodes[i];
    ac.chain = res;
    ac.cur = res[res.length - 1] || null;
    return res;
  }
  /* Build the rows of the folder in view from the level context above it. Lookup results, tags and English words of
     rows with the same kind and name stay. */
  function albumFolderRebuild(ac) {
    const A = window.FileCraftAlbums;
    if (!A || !ac) return;
    albumFolderResolve(ac);
    const cur = ac.cur, ctx = cur ? cur.context : { level: 'auto' }, key = cur ? cur.key : '';
    const old = new Map();
    (ac.items || []).forEach((it) => { if (it && it.name) old.set(it.kind + ':' + it.name, it); });
    const items = [];
    for (const d of ac.node.dirs || []) {
      const k = key ? key + ' / ' + d.name : d.name;
      const stored = albumLevelStored(k), guessed = A.guessLevel(d.name, layoutNamesAll());
      const o = old.get('folder:' + d.name);
      const g = A.folderGuessWithContext(A.parseName(d.name, { folder: true }), ctx);
      items.push({ kind: 'folder', name: d.name, guess: g, en: albumEnMerge(o ? o.en : null, d.name, g), level: stored !== 'auto' ? stored : guessed, stored: stored, guessed: guessed, key: k, context: ctx, res: o ? o.res : null, busy: false, error: o ? o.error : '' });
    }
    for (const f of ac.node.files || []) if (ALBUM_EXTS.test(f.name)) {
      const o = old.get('file:' + f.name);
      const raw = A.guessHints({ name: f.name, folder: ac.node.name, tags: (o && o.tags) || {} });
      const g = A.fileGuessWithContext(raw, ctx);
      items.push({ kind: 'file', name: f.name, file: f.file, folderName: ac.node.name, tags: o ? o.tags : undefined, guess: g, en: albumEnMerge(o ? o.en : null, f.name, g), context: ctx, res: o ? o.res : null, busy: false, error: o ? o.error : '' });
    }
    ac.items = items;
    ac.node._albumItems = items;
    albumFolderApplyWords();
  }
  /* Read the tags of the audio files in the dialog and set their track guesses with the folder context. */
  async function albumFolderFillTags(ac) {
    const A = window.FileCraftAlbums;
    if (!A || !ac) return;
    const node = ac.node;
    for (const it of ac.items || []) {
      if (it.kind !== 'file') continue;
      if (it.tags !== undefined) { it.filling = false; continue; }
      if (!it.file || typeof it.file.slice !== 'function') { it.tags = {}; it.filling = false; continue; }
      try {
        it.tags = typeof A.readFileTags === 'function' ? await A.readFileTags(it.file) : A.parseTags(await it.file.slice(0, 1024 * 1024).arrayBuffer());
      } catch (e) { it.tags = {}; }
      it.guess = A.fileGuessWithContext(A.guessHints({ name: it.name, folder: node.name, tags: it.tags || {} }), it.context || {});
      it.en = albumEnMerge(it.en, it.name, it.guess);
      it.filling = false;
      if (state.albumFolder && state.albumFolder.cfg === ac.cfg) syncAlbumFolderDialog();
    }
  }
  function applyAlbumFolderLevel(sel) {
    const A = window.FileCraftAlbums, ctx = state.albumFolder;
    if (!A || !ctx || !sel) return;
    const idx = Number(sel.dataset.albumLevel);
    const key = idx === -1 ? ((ctx.cur && ctx.cur.key) || '') : ((ctx.items[idx] && ctx.items[idx].kind === 'folder') ? ctx.items[idx].key : '');
    if (!key) return;
    albumLevelSet(key, String(sel.value || 'auto'));
    albumFolderRebuild(ctx);
    syncAlbumFolderDialog();
    renderSidebar();
  }

  /* Tags read from the audio file shown in one Album names row (Build 97). */
  function albumRowTagsHTML(it) {
    if (!it || it.kind !== 'file') return '';
    const t = it.tags;
    if (t === undefined) return '<div class="fc-album-tags"><span class="fc-dim">Tags: reading the file…</span></div>';
    const Tw = window.FileCraftTagWrite;
    const lab = (Tw && Tw.FIELD_LABELS) || {};
    const keys = ['album', 'albumArtist', 'artist', 'year', 'genre', 'track', 'disc', 'label', 'bpm'];
    const bits = [];
    for (const k of keys) { const v = t && t[k]; if (v) bits.push('<span class="fc-dim">' + esc(lab[k] || k) + ':</span> ' + esc(v)); }
    if (!bits.length) return '<div class="fc-album-tags"><span class="fc-pill">Tags</span> <span class="fc-dim">no tags in this file</span></div>';
    return '<div class="fc-album-tags"><span class="fc-pill">Tags</span> ' + bits.join(' · ') + '</div>';
  }
  /* Album names dialog for a Case files folder: guesses each subfolder and audio file and looks them up. */
  function albumFolderHTML() {
    const A = window.FileCraftAlbums, ctx = state.albumFolder;
    if (!A || !ctx) return '';
    const upBtn = (ctx.node !== ctx.rootNode && ctx.node && ctx.node.parent) ? '<button class="btn sm" type="button" data-action="album-folder-up">← Up one folder</button>' : '';
    const cur = ctx.cur || null, curInfo = A.levelInfo(cur ? cur.level : 'auto');
    const chain = ctx.chain || [], aboveBits = chain.slice(0, -1).map((c) => '<b>' + esc(c.name) + '</b> <span class="fc-pill">' + esc(A.levelInfo(c.level).label) + '</span>');
    let out = '<div class="fc-album-levelbar"><label for="fc-album-level">This folder is</label>' +
      '<select id="fc-album-level" data-album-level="-1" title="' + esc(curInfo.hint) + '">' + albumLevelOptionsHTML(A, cur ? cur.stored : 'auto', cur ? cur.guessed : 'auto') + '</select>' +
      '<span class="fc-dim">— <b>' + esc(curInfo.label) + '</b>: ' + esc(curInfo.hint) + ' Inside: ' + esc(curInfo.under) + '.</span>' +
      '<button class="btn sm" type="button" data-action="layout-names-open" data-name="' + esc(ctx.node.name) + '" title="Manage your own layout folder names (for example Collection or CD Rips). Folders with one of these exact names are guessed Layout folder (keep) in this browser.">Layout folder names…</button></div>';
    if (aboveBits.length) out += '<div class="fc-album-above"><span class="fc-dim">Above:</span> ' + aboveBits.join(' <span class="fc-dim">›</span> ') + '</div>';
    out += albumSourceBarHTML();
    const ctxCounts = Counts && Counts.nodeCounts(ctx.node);
    const ctxAudio = ctx.items.filter((it) => it.kind === 'file').length;
    let folderLine = ctx.items.length + ' item' + (ctx.items.length === 1 ? '' : 's') + ' in this folder';
    if (ctxAudio) folderLine += ' · ' + ctxAudio + ' audio';
    if (ctxCounts && ctxCounts.folders) folderLine += ' · ' + (ctxCounts.complete ? Counts.count(ctxCounts.treeItems, 'item') : ctxCounts.treeItems + '+ items') + ' in tree';
    out += '<div class="fc-album-bar fc-album-foldbar"><span class="fc-dim">' + folderLine + '.</span><span class="fc-album-item-act">' + upBtn +
      '<button class="btn sm" type="button" data-action="album-folder-copyall" title="Copy every combined album and track name in this folder, one name on each line">Copy all names</button>' +
      '<button class="btn sm" type="button" data-action="album-folder-renames" title="Show the new folder and file names. Pick the names to change, confirm, and only then FileCraft renames them on disk.">Rename preview…</button>' +
      (ctx.items.some((it) => it.kind === 'file') ? '<button class="btn sm" type="button" data-action="album-folder-move" title="Move the audio files in this folder into a saved layout tree (for example Music / Lossless / Artist / (Year) Album). You see the old and new path first, then confirm.">Move into layout…</button>' : '') +
      (ctx.items.some((it) => albumFolderCanLookup(A, it)) ? '<button class="btn sm" type="button" data-action="album-folder-all"' + (ctx.running ? ' disabled' : '') + '>' + (ctx.running ? 'Looking up…' : 'Look up all') + '</button>' : '') + '</span></div>';
    ctx.items.forEach((it, i) => {
      const g = it.guess || (it.kind === 'folder' ? A.parseName(it.name, { folder: true }) : {});
      const en = it.en || null;
      const isFolder = it.kind === 'folder';
      const lv = isFolder ? (it.level || 'auto') : '';
      const lvInfo = isFolder ? A.levelInfo(lv) : null;
      const releaseLike = isFolder && (lv === 'auto' || A.isReleaseLevel(lv));
      const albumName = isFolder ? A.folderLevelName(it) : A.albumNameFor(it);
      const trackName = isFolder ? '' : A.trackLevelName(it);
      const nameLab = isFolder ? (releaseLike ? 'Album name' : (lv === 'structure' ? 'Kept name' : (lv === 'label' ? 'Label name' : (lv === 'discography' ? 'Discography' : (A.isMediaLevel(lv) ? 'Media folder' : 'Folder name'))))) : 'Album name';
      const chip = isFolder ? 'DIR' : ((it.name.match(/\.([A-Za-z0-9]{1,6})$/) || ['', 'AUD'])[1].toUpperCase().slice(0, 5));
      const extra = isFolder ? '' : [g.title, g.version ? '(' + g.version + ')' : '', g.track ? 'track ' + g.track : ''].filter(Boolean).join(' · ');
      const dirNode = isFolder ? ((ctx.node.dirs || []).find((x) => x.name === it.name) || null) : null;
      const dirCounts = dirNode && Counts ? Counts.nodeCounts(dirNode) : null;
      const dirCountText = isFolder ? (dirCounts ? Counts.short(dirCounts) : 'open to count') : '';
      const coverThumb = isFolder ? (dirNode ? coverSlotHTML(() => folderCoverUrl(ctx, dirNode), 'fc-cov-row') : '') : (it.file ? coverSlotHTML(() => coverUrlForFile(it.file), 'fc-cov-row') : '');
      out += '<div class="fc-album-item"><div class="fc-album-item-head">' + coverThumb + '<span class="fc-chip sm" style="--k:' + (isFolder ? '#8a6d1f' : '#57534e') + '">' + esc(chip) + '</span><b>' + esc(it.name) + '</b>' + (extra ? ' <span class="fc-dim">' + esc(extra) + '</span>' : '') + (dirCountText ? ' <span class="fc-dim fc-album-count">· ' + esc(dirCountText) + '</span>' : '') + '</div>';
      if (isFolder) out += '<div class="fc-album-rowlevel"><label>Inside <select data-album-level="' + i + '" title="' + esc(lvInfo.hint) + '">' + albumLevelOptionsHTML(A, it.stored || 'auto', it.guessed || 'auto') + '</select></label> <span class="fc-dim">— <b>' + esc(lvInfo.label) + '</b>: ' + esc(lvInfo.under) + '</span></div>';
      out += '<div class="fc-album-item-guess">' + (albumName ? nameLab + ': <strong>' + esc(albumName) + '</strong>' + copyBtn(albumName) : '<span class="fc-dim">Not enough name text to guess an album.</span>') + (g.altArtist ? ' <span class="fc-dim">(also written ' + esc(g.altArtist) + ')</span>' : '') +
        (trackName ? '<br>Track name: <strong>' + esc(trackName) + '</strong>' + copyBtn(trackName) : '') + '</div>';
      out += albumRowTagsHTML(it);
      const enText = albumEnglishText(en);
      const canEn = albumTranslatable(g);
      if (enText) out += '<div class="fc-album-en"><span class="fc-dim">English meaning:</span> ' + esc(enText) + ' <span class="fc-dim">— added in brackets to the name</span></div>';
      if (en || canEn) out += albumEnInputsHTML(g, en, 'data-album-en="folder" data-index="' + i + '"');
      const openBtn = isFolder ? '<button class="btn sm" type="button" data-action="album-folder-open" data-index="' + i + '"' + (it.busy || it.enBusy ? ' disabled' : '') + '>Open folder</button>' : '';
      const lookBtn = (!isFolder || releaseLike) ? '<button class="btn sm" type="button" data-action="album-folder-lookup" data-index="' + i + '"' + (it.busy || it.enBusy ? ' disabled' : '') + '>' + (it.busy ? (it.retry ? 'Retry in ' + (Math.max(1, parseInt((it.retry.match(/in (\d+)/) || [0, 1])[1], 10))) + ' s…' : 'Looking up…') : (it.res ? 'Look up again' : 'Look up')) + '</button>' : '';
      const amzBtn = '<button class="btn sm" type="button" data-action="album-amazon" data-index="' + i + '"' + (it.busy || it.enBusy ? ' disabled' : '') + ' title="Paste an Amazon link for this item: look it up by ASIN on MusicBrainz, or use an Amazon image link as the album cover">Amazon link…</button>';
      out += '<div class="fc-album-item-act">' + openBtn + lookBtn + amzBtn +
        ' <button class="btn sm" type="button" data-action="album-folder-en" data-index="' + i + '"' + (it.busy || it.enBusy || !canEn ? ' disabled' : '') + ' title="' + (canEn ? 'Look up the English meaning with the name translator and add it in brackets to the original name. Only the name text is sent.' : 'The name is already in English letters.') + '">' + (it.enBusy ? 'Getting English…' : (enText ? 'English meaning ✓' : 'English meaning')) + '</button></div>';
      out += albumSearchLinksHTML(A.withEnglish(g, it.en));
      if (it.amazon) out += '<div class="fc-album-meta"><span class="fc-dim">Amazon ASIN</span> <b>' + esc(it.amazon.asin) + '</b>' + (it.amazon.text ? ' <span class="fc-dim">· link text:</span> "' + esc(it.amazon.text) + '"' : '') + (it.amazon.productUrl ? ' · <a class="fc-mini fc-album-link" href="' + esc(it.amazon.productUrl) + '" target="_blank" rel="noopener">Open on Amazon</a>' : '') + '</div>';
      if (it.enErr) out += '<div class="fc-album-err">' + esc(it.enErr) + '</div>';
      if (it.error) out += '<div class="fc-album-err">' + esc(it.error) + '</div>';
      if (it.busy && it.retry) out += '<div class="fc-album-note">' + esc(it.retry) + '</div>';
      if (it.pick && it.pickLabel) out += '<div class="fc-album-using"><span class="fc-pill ok">In use</span> <span class="fc-dim">Result used for the names:</span> <b>' + esc(it.pickLabel) + '</b></div>';
      if (it.res) {
        if (!it.res.candidates.length) out += '<div class="fc-album-res"><p class="fc-dim">' + esc(it.res.note || 'No album was found.') + '</p></div>';
        else {
          const eh = A.withEnglish(g, it.en);
          const list = it.res.candidates.slice().sort((a, b) => albumCandRank(A, eh, b) - albumCandRank(A, eh, a) || (b.score || 0) - (a.score || 0)).slice(0, 5);
          out += '<div class="fc-album-res"><div class="fc-dim">From ' + esc(it.res.source) + ' — top ' + list.length + ' of ' + it.res.candidates.length + ' result' + (it.res.candidates.length === 1 ? '' : 's') + ':</div>' + (it.res.note ? '<div class="fc-album-note">' + esc(it.res.note) + '</div>' : '');
          list.forEach((c) => { out += albumCandidateHTML(A, g, c, false, it.en, i, !!it.pick && albumCandKey(c) === it.pick); });
          out += '</div>';
        }
      }
      out += '</div>';
    });
    return out;
  }
  function syncAlbumFolderDialog() {
    const ctx = state.albumFolder;
    if (!ctx || !state.dialog || state.dialog !== ctx.cfg) return;
    const body = $('fc-dialog-body');
    if (body) { body.innerHTML = albumFolderHTML(); hydrateCovers(body); }
  }
  async function runAlbumFolderEnglish(i) {
    const A = window.FileCraftAlbums, ctx = state.albumFolder;
    if (!A || !ctx) return;
    const it = ctx.items[i]; if (!it || it.busy || it.enBusy) return;
    const g = it.guess || (it.kind === 'folder' ? A.parseName(it.name, { folder: true }) : {});
    it.guess = g;
    if (!albumTranslatable(g)) { it.enErr = 'The name is already in English letters.'; syncAlbumFolderDialog(); return; }
    it.enBusy = true; it.enErr = '';
    syncAlbumFolderDialog();
    try {
      const e = await albumEnglishFor(g);
      const m = albumEnMerge(e, it.name, g);
      if (m) it.en = m;
      else it.enErr = 'The translator gave no English meaning for this name. Type the English words above.';
    } catch (e) { it.enErr = 'Could not get the English meaning: ' + ((e && e.message) || String(e)); }
    albumFolderApplyWords();
    it.enBusy = false;
    syncAlbumFolderDialog();
  }
  async function runAlbumFolderLookup(i, noAsk) {
    const A = window.FileCraftAlbums, ctx = state.albumFolder;
    if (!A || !ctx) return;
    const it = ctx.items[i]; if (!it || it.busy || it.enBusy) return;
    if (!albumFolderCanLookup(A, it)) { if (!noAsk) toast('This folder is kept as it is. Look up is for album folders and tracks.'); return; }
    /* A new lookup starts from the local names again when a result was used before. */
    if (it.guessBase) { it.guess = Object.assign({}, it.guessBase); it.guessBase = null; }
    it.pick = ''; it.pickLabel = '';
    const g = it.guess || (it.kind === 'folder' ? A.parseName(it.name, { folder: true }) : {});
    it.guess = g;
    it.en = albumEnMerge(it.en, it.name, g);
    it.busy = true; it.error = ''; it.enErr = ''; it.retry = '';
    syncAlbumFolderDialog();
    if (!it.en && albumTranslatable(g)) {
      try { const e = await albumEnglishFor(g); const m = albumEnMerge(e, it.name, g); if (m) it.en = m; } catch (e2) { /* look up with the original name */ }
    }
    const eh = it.en ? A.withEnglish(g, it.en) : Object.assign({}, g);
    /* Level-aware lookup: the release type of the folder level (EP, Single, Compilation) goes into the lookup. */
    const tag = it.kind === 'folder' ? A.levelTag(it.level) : (g.type || '');
    if (tag) eh.type = tag;
    const q = albumQueryFor(eh);
    if (!q.artist && !q.album && !q.title && eh.title) q.text = eh.title;
    if (!q.artist && !q.album && !q.title && !q.text) { it.busy = false; it.error = 'Not enough text in this name to look up an album. Rename it to Artist - Album, or add tags to the audio file.'; syncAlbumFolderDialog(); return; }
    try { it.res = await A.lookup(q, albumLookupOpts((info) => { if (state.albumFolder !== ctx || ctx.items[i] !== it) return; it.retry = retryText(info); syncAlbumFolderDialog(); })); } catch (e) { it.error = (e && e.message) || String(e); it.res = null; }
    it.busy = false; it.retry = '';
    syncAlbumFolderDialog();
    if (!noAsk && it.res && it.res.candidates && it.res.candidates.length) {
      openAlbumPickDialog({ res: it.res, query: it.res.query || '', hints: g, en: it.en || null, sub: 'Album names for "' + it.name + '"', onDone: (c) => {
        if (c) albumPickToGuess(it, c);
        if (!state.albumFolder || state.albumFolder !== ctx) { closeDialog(); return; }
        ctx.cfg.html = albumFolderHTML();
        openDialog(ctx.cfg);
        if (c) toast('Using ' + albumPickLabel(c) + '.');
      } });
    }
  }
  /* Look up is only for album folders and tracks. Kept layout folders (Music, Lossless, Albums …), media folders,
     labels and discography folders keep their names and pass context down; they are never looked up or renamed. */
  function albumFolderCanLookup(A, it) {
    if (!it) return false;
    if (it.kind !== 'folder') return true;
    const lv = it.level || 'auto';
    return lv === 'auto' || !!A.isReleaseLevel(lv);
  }
  async function runAlbumFolderLookupAll() {
    const A = window.FileCraftAlbums;
    const ctx = state.albumFolder; if (!A || !ctx || ctx.running) return;
    ctx.running = true; syncAlbumFolderDialog();
    for (let i = 0; i < ctx.items.length; i++) {
      if (!state.albumFolder || state.albumFolder !== ctx) break;
      if (ctx.items[i].res) continue;
      if (!albumFolderCanLookup(A, ctx.items[i])) continue;
      await runAlbumFolderLookup(i, true);
    }
    ctx.running = false; syncAlbumFolderDialog();
  }
  async function openAlbumFolderDialog(entry, startNode) {
    const A = window.FileCraftAlbums;
    if (!A) return;
    const rootNode = findFolderNode(entry.node, entry.openPath) || entry.node;
    const node = startNode || rootNode;
    if (!node.loaded) { toast('Reading the folder…'); try { await loadFolderNode(node); } catch (e) { /* shown as a note below */ } }
    const names = [];
    let cur = node;
    while (cur) { names.unshift(cur.name); if (cur === rootNode) break; cur = cur.parent; }
    const cfg = { title: 'Album names in "' + names.join(' / ') + '"', sub: 'Guessed from folder and file names. Set what each folder is to tell FileCraft what is under it. Only text goes to MusicBrainz, iTunes or Discogs; the files are not uploaded.', html: '', msg: '', buttons: [{ label: 'Close', act: closeDialog }], wide: true };
    const ac = { entryId: entry.id, node: node, rootNode: rootNode, items: node._albumItems || [], cfg: cfg, running: false };
    state.albumFolder = ac;
    albumFolderRebuild(ac);
    if (!ac.items.length) { state.albumFolder = null; toast('This folder has no subfolders or audio files to check.'); return; }
    cfg.html = albumFolderHTML();
    openDialog(cfg);
    albumFolderFillTags(ac);
  }
  async function runAlbumFolderOpen(i) {
    const A = window.FileCraftAlbums, ctx = state.albumFolder;
    if (!A || !ctx || ctx.running) return;
    const it = ctx.items[i]; if (!it || it.kind !== 'folder') return;
    const dir = (ctx.node.dirs || []).find((d) => d.name === it.name); if (!dir) return;
    const entry = state.entries.find((x) => x.id === ctx.entryId); if (!entry) return;
    await openAlbumFolderDialog(entry, dir);
  }
  async function runAlbumFolderUp() {
    const ctx = state.albumFolder;
    if (!ctx || !ctx.node || ctx.node === ctx.rootNode || !ctx.node.parent) return;
    const entry = state.entries.find((x) => x.id === ctx.entryId); if (!entry) return;
    await openAlbumFolderDialog(entry, ctx.node.parent);
  }
  /* Amazon link dialog of one Album names item: an album link or ASIN looks the item up on MusicBrainz by ASIN
     (then by the link words); an Amazon image link becomes the album cover of this folder. */
  function openAlbumAmazonDialog(idx) {
    const ctx = state.albumFolder;
    if (!ctx || !ctx.items[idx]) return;
    state.albumAmazon = { ctx: ctx, idx: idx, input: '', busy: false, error: '', cfg: null };
    renderAlbumAmazon();
  }
  function renderAlbumAmazon() {
    const am = state.albumAmazon, ctx = am && am.ctx, it = ctx && ctx.items[am.idx];
    if (!am || !ctx || !it) return;
    let html = '<p>Paste an Amazon link for <strong>' + esc(it.name) + '</strong>.</p>' +
      '<div class="fc-album-srcbar"><label for="fc-amazon-item-q">Amazon link</label><input id="fc-amazon-item-q" value="' + esc(am.input) + '" placeholder="Paste an Amazon album link, ASIN or Amazon image link" autocomplete="off" spellcheck="false"><button class="btn sm" type="button" data-action="album-amazon-go"' + (am.busy ? ' disabled' : '') + '>' + (am.busy ? 'Looking up…' : 'Use link') + '</button></div>' +
      '<div class="fc-dim">A web page cannot read Amazon pages (they need a sign-in and block other sites). Open the album on Amazon, copy the link in the address bar and paste it here: FileCraft reads the ASIN and looks it up on MusicBrainz, then by the words in the link. To use an Amazon cover, right-click the cover image on the Amazon page and choose Copy image address, then paste that image link here: FileCraft writes it as the album cover of the audio files in this folder.</div>';
    if (am.error) html += '<div class="fc-rename-err">' + esc(am.error) + '</div>';
    const cfg = { title: 'Amazon link', sub: 'Item "' + it.name + '" · Folder "' + ctx.node.name + '"', html: html, msg: '', buttons: [{ label: 'Back to album names', act: albumAmazonBack }, { label: 'Use link', primary: true, act: runAlbumAmazon }], wide: true };
    am.cfg = cfg; state.dialog = cfg; openDialog(cfg);
  }
  function albumAmazonBack() {
    const am = state.albumAmazon, ctx = am && am.ctx;
    state.albumAmazon = null;
    if (!ctx || !ctx.cfg) { closeDialog(); return; }
    state.albumFolder = ctx;
    ctx.cfg.html = albumFolderHTML();
    openDialog(ctx.cfg);
  }
  async function runAlbumAmazon() {
    const A = window.FileCraftAlbums, am = state.albumAmazon, ctx = am && am.ctx;
    if (!A || !am || !ctx || am.busy) return;
    const it = ctx.items[am.idx];
    if (!it) return;
    const p = A.parseAmazon(am.input || '');
    am.error = '';
    if (!p) { am.error = 'That is not an Amazon link or ASIN. Open the album on Amazon, copy the link in the address bar and paste it here.'; renderAlbumAmazon(); return; }
    if (p.kind === 'image') {
      state.albumAmazon = null;
      state.albumFolder = ctx;
      openAlbumCoverFromImage(ctx, p.imageUrl);
      return;
    }
    if (!p.asin) { am.error = 'The link has no Amazon ASIN. Open one album page on Amazon (the address has /dp/ or /albums/ and an ASIN) and copy that link, or paste an Amazon image link to use it as the cover.'; renderAlbumAmazon(); return; }
    am.busy = true; am.error = '';
    renderAlbumAmazon();
    it.busy = true; it.error = '';
    const okCand = (c) => c && c.source === 'MusicBrainz' && /^[0-9a-f-]{36}$/i.test(String(c.id || ''));
    let cands = [], note = '';
    try {
      const res = await A.lookup({ asin: p.asin }, { source: 'musicbrainz', limit: 8 });
      cands = (res.candidates || []).filter(okCand);
      if (!cands.length && p.text) {
        const res2 = await A.lookup({ text: p.text }, { source: 'musicbrainz', limit: 8 });
        const c2 = (res2.candidates || []).filter(okCand);
        if (c2.length) { cands = c2; note = 'No MusicBrainz release has Amazon ASIN ' + p.asin + '. Results come from the link text "' + p.text + '".'; }
        else note = res2.note || res.note || '';
      } else if (!cands.length) note = res.note || '';
    } catch (e) { note = (e && e.message) || String(e); }
    if (state.albumAmazon !== am) return;
    const busy = /busy/i.test(note);
    it.amazon = { asin: p.asin, text: p.text || '', productUrl: p.productUrl || p.url || '' };
    it.res = { source: 'MusicBrainz', query: 'Amazon ASIN ' + p.asin, candidates: cands, note: cands.length ? note : (busy ? note : ('No MusicBrainz release was found for Amazon ASIN ' + p.asin + (p.text ? ' or "' + p.text + '"' : '') + '.' + (note ? ' ' + note : ''))) };
    it.busy = false;
    state.albumAmazon = null;
    state.albumFolder = ctx;
    ctx.cfg.html = albumFolderHTML();
    openDialog(ctx.cfg);
    toast(cands.length ? 'Amazon ASIN ' + p.asin + ': ' + cands.length + ' MusicBrainz result' + (cands.length === 1 ? '' : 's') + '.' : (busy ? 'MusicBrainz is busy right now. Try again in a moment.' : 'Amazon ASIN ' + p.asin + ': no MusicBrainz release was found.'));
  }

  /* ---------- album-level cover picker: Cover Art Archive images (front, back, booklet) at 250, 500 or 1200 pixels, written into every audio file of the folder ---------- */
  function albumCoverFiles(ctx) {
    return ((ctx && ctx.items) || []).filter((it) => it.kind === 'file' && it.file);
  }
  function albumCoverLabel(cov) {
    const A = window.FileCraftAlbums, im = cov && cov.images && cov.images[cov.sel];
    if (!A || !im) return '';
    return A.caaTypeLabel(im) + (im.comment ? ' — ' + im.comment : '');
  }
  function openAlbumCoverPicker(idx, mbid, source, releaseId) {
    const A = window.FileCraftAlbums, ctx = state.albumFolder;
    if (!A || !ctx) return;
    const it = ctx.items[idx];
    let label = '';
    const res = it && it.res;
    if (res && res.candidates) {
      const c = res.candidates.find((x) => (source === 'discogs' ? x.id === 'discogs-' + releaseId : x.id === mbid));
      if (c) label = [c.artist, c.title, c.year].filter(Boolean).join(' — ');
    }
    const src = source === 'discogs' ? 'discogs' : 'musicbrainz';
    const cov = { ctx: ctx, mbid: mbid, source: src, releaseId: releaseId || '', label: label, images: [], sel: 0, size: 500, step: 'busy', error: '', note: '', retry: '', details: null, result: null, busy: false, cfg: null, amazonUrl: '' };
    state.albumCover = cov;
    renderAlbumCoverPicker();
    const onRetryCover = (info) => { if (state.albumCover !== cov || cov.step !== 'busy') return; cov.retry = retryText(info); renderAlbumCoverPicker(); };
    (async () => {
      const r = src === 'discogs' ? await A.discogsRelease(cov.releaseId, { token: albumDiscogsToken(), onRetry: onRetryCover }) : await A.caaRelease(mbid, { onRetry: onRetryCover });
      if (state.albumCover !== cov) return;
      cov.busy = false; cov.retry = '';
      if (!r || !r.ok) { cov.step = 'error'; cov.error = (r && r.error) || (src === 'discogs' ? 'Discogs did not answer.' : 'Cover Art Archive did not answer.'); renderAlbumCoverPicker(); return; }
      cov.images = r.images || [];
      cov.details = r.details || null;
      cov.note = r.note || '';
      if (!cov.images.length) { cov.step = 'none'; renderAlbumCoverPicker(); return; }
      /* Front cover first. */
      const fi = cov.images.findIndex((im) => im.front);
      cov.sel = fi >= 0 ? fi : 0;
      cov.step = 'pick';
      renderAlbumCoverPicker();
    })();
  }
  /* Album cover from an Amazon image link (the user copies the image address on the Amazon page). Same write and
     undo path as the Cover Art Archive picker, with one image and no size choice. */
  function openAlbumCoverFromImage(ctx, url) {
    if (!ctx || !url) return;
    const cov = { ctx: ctx, mbid: '', label: 'Amazon image', images: [], sel: 0, size: 0, step: 'pick', error: '', note: '', result: null, busy: false, cfg: null, amazonUrl: url };
    state.albumCover = cov;
    renderAlbumCoverPicker();
  }
  function albumCoverTitle(cov) {
    if (cov && cov.amazonUrl) return 'Amazon image';
    return albumCoverLabel(cov);
  }
  function renderAlbumCoverPicker() {
    const A = window.FileCraftAlbums, cov = state.albumCover, ctx = cov && cov.ctx;
    if (!A || !cov || !ctx) return;
    const files = albumCoverFiles(ctx), n = files.length;
    let html = '', buttons = [];
    const sub = (cov.label ? cov.label + ' · ' : '') + 'Folder "' + ctx.node.name + '"';
    const disc = cov.source === 'discogs';
    const srcName = disc ? 'Discogs' : 'Cover Art Archive';
    if (cov.step === 'busy') {
      html = '<p id="fc-caa-busy">' + esc(cov.retry || ('Reading the cover art list of this release from ' + srcName + '…')) + '</p>';
      buttons = [{ label: 'Loading…' }];
    } else if (cov.step === 'error') {
      html = '<div class="fc-rename-err">' + esc(cov.error) + '</div>';
      buttons = [{ label: 'Back to album names', primary: true, act: albumCoverBack }];
    } else if (cov.step === 'none') {
      const noneUrl = disc ? 'https://www.discogs.com/release/' + encodeURIComponent(cov.releaseId) : 'https://coverartarchive.org/release/' + encodeURIComponent(cov.mbid);
      html = '<p>' + esc(cov.note || (srcName + ' has no cover art for this release.')) + '</p><p class="fc-dim">Look at the release on ' + srcName + ': <a href="' + esc(noneUrl) + '" target="_blank" rel="noopener">' + esc(disc ? 'discogs.com' : 'coverartarchive.org') + '</a>. Or set a cover from a file or the web in the tag editor.</p>';
      buttons = [{ label: 'Back to album names', primary: true, act: albumCoverBack }];
    } else if (cov.step === 'pick' && cov.amazonUrl) {
      const url = cov.amazonUrl;
      html = '<p>Write this Amazon image as the cover of all ' + n + ' audio file' + (n === 1 ? '' : 's') + ' in this folder? Only the image link goes to Amazon to load the picture.</p>' +
        '<div class="fc-caa-preview"><img src="' + esc(url) + '" alt="Amazon cover preview"></div>' +
        (cov.note ? '<div class="fc-dim">' + esc(cov.note) + '</div>' : '');
      if (!n) html += '<div class="fc-rename-err">This folder has no audio files to write the cover into.</div>';
      html += '<p class="fc-dim">FileCraft downloads the image and writes it into each audio file on your disk. The old cover image in each file is replaced; the tags stay as they are. There is no backup copy. You can undo this with <b>Undo last</b> in the tag editor of this folder (in this browser).</p>';
      if (cov.error) html += '<div class="fc-rename-err">' + esc(cov.error) + '</div>';
      buttons = n ? [{ label: 'Back to album names', act: albumCoverBack }, { label: 'Write cover to ' + n + ' file' + (n === 1 ? '' : 's') + '…', primary: true, act: albumCoverNext }] : [{ label: 'Back to album names', primary: true, act: albumCoverBack }];
    } else if (cov.step === 'pick') {
      const im = cov.images[cov.sel] || cov.images[0];
      const url = A.caaImageUrl(im, cov.size);
      html = disc
        ? '<p>Pick an image. All ' + n + ' audio file' + (n === 1 ? '' : 's') + ' in this folder get the same album cover. The release id and your Discogs token go to Discogs; the image comes from i.discogs.com.</p>'
        : '<p>Pick an image and a size. All ' + n + ' audio file' + (n === 1 ? '' : 's') + ' in this folder get the same album cover. Only the release id goes to the Cover Art Archive; the image comes from archive.org.</p>';
      html += '<div class="fc-caa-list">';
      cov.images.forEach((x, i) => {
        html += '<label class="fc-caa-row"><input type="radio" name="fc-caa-img" data-caa-image="' + i + '"' + (i === cov.sel ? ' checked' : '') + '><span><strong>' + esc(A.caaTypeLabel(x)) + '</strong>' + (x.comment ? ' <span class="fc-dim">— ' + esc(x.comment) + '</span>' : '') + '</span></label>';
      });
      html += '</div>';
      if (disc && cov.details) {
        const dt = cov.details, dBits = [dt.year ? String(dt.year) : '', dt.country, dt.label, dt.catno ? 'Cat ' + dt.catno : '', dt.format, dt.genres].filter(Boolean).join(' · ');
        if (dBits) html += '<div class="fc-dim">Release: ' + esc(dt.title || '') + ' — ' + esc(dBits) + (dt.url ? ' · <a href="' + esc(dt.url) + '" target="_blank" rel="noopener">Open on Discogs</a>' : '') + '</div>';
      }
      html += disc
        ? '<div class="fc-album-srcbar"><span class="fc-dim">' + esc(A.caaTypeLabel(im) + ' · Discogs image') + '</span></div>'
        : '<div class="fc-album-srcbar"><label for="fc-caa-size">Size</label><select id="fc-caa-size"><option value="250"' + (cov.size === 250 ? ' selected' : '') + '>250 px (small)</option><option value="500"' + (cov.size === 500 ? ' selected' : '') + '>500 px (medium)</option><option value="1200"' + (cov.size === 1200 ? ' selected' : '') + '>1200 px (largest)</option></select><span class="fc-dim">' + esc(A.caaTypeLabel(im) + ' · ' + cov.size + ' px') + '</span></div>';
      if (url) html += '<div class="fc-caa-preview"><img src="' + esc(url) + '" alt="Cover preview"></div>';
      if (!n) html += '<div class="fc-rename-err">This folder has no audio files to write the cover into.</div>';
      html += '<p class="fc-dim">FileCraft writes the cover into ' + n + ' audio file' + (n === 1 ? '' : 's') + ' on your disk. The old cover image in each file is replaced; the tags stay as they are. There is no backup copy. You can undo this with <b>Undo last</b> in the tag editor of this folder (in this browser).</p>';
      if (cov.error) html += '<div class="fc-rename-err">' + esc(cov.error) + '</div>';
      buttons = n ? [{ label: 'Back to album names', act: albumCoverBack }, { label: 'Write cover to ' + n + ' file' + (n === 1 ? '' : 's') + '…', primary: true, act: albumCoverNext }] : [{ label: 'Back to album names', primary: true, act: albumCoverBack }];
    } else if (cov.step === 'confirm') {
      const im = cov.images[cov.sel];
      const url = cov.amazonUrl || A.caaImageUrl(im, cov.size);
      html = cov.amazonUrl ? '<p><strong>Write the Amazon image as the cover into ' + n + ' audio file' + (n === 1 ? '' : 's') + ' in "' + esc(ctx.node.name) + '"?</strong></p>' : '<p><strong>Write the ' + esc(albumCoverLabel(cov)) + ' cover (' + (disc ? 'Discogs image' : cov.size + ' px') + ') into ' + n + ' audio file' + (n === 1 ? '' : 's') + ' in "' + esc(ctx.node.name) + '"?</strong></p>';
      html += '<p class="fc-dim">FileCraft downloads the image and writes it into each file on your disk. The tags stay as they are. There is no backup copy. You can undo this with Undo last in the tag editor of this folder (in this browser).</p>';
      if (url) html += '<div class="fc-caa-preview"><img src="' + esc(url) + '" alt="Cover preview"></div>';
      html += '<ul class="fc-rename-confirm">' + files.map((it) => '<li>' + esc(it.name) + '</li>').join('') + '</ul>';
      if (cov.error) html += '<div class="fc-rename-err">' + esc(cov.error) + '</div>';
      buttons = [{ label: 'Back', act: () => { cov.step = 'pick'; cov.error = ''; renderAlbumCoverPicker(); } }, { label: 'Yes, write cover to ' + n + ' file' + (n === 1 ? '' : 's'), primary: true, act: runAlbumCoverWrite }];
    } else if (cov.step === 'working') {
      html = '<p>Writing the cover into ' + n + ' audio file' + (n === 1 ? '' : 's') + '…</p>';
      buttons = [{ label: 'Working…' }];
    } else if (cov.step === 'done') {
      const res = cov.result || { done: [], errors: [] };
      html = '<p><strong>Cover written into ' + res.done.length + ' of ' + n + ' file' + (n === 1 ? '' : 's') + '.</strong>' + (res.errors.length ? ' ' + res.errors.length + ' failed.' : '') + '</p>';
      if (res.errors.length) html += '<ul class="fc-rename-err">' + res.errors.map((x) => '<li>✗ ' + esc(x) + '</li>').join('') + '</ul>';
      html += '<p class="fc-dim">Undo last in the tag editor of this folder puts the old cover image back (in this browser).</p>';
      buttons = [{ label: 'Back to album names', primary: true, act: albumCoverBack }];
    }
    const cfg = { title: 'Album cover', sub: sub, html: html, msg: '', buttons: buttons, wide: true };
    cov.cfg = cfg; state.albumCoverCfg = cfg; state.dialog = cfg; openDialog(cfg);
  }
  /* ---------- Discogs release details: labels, catalog number, format, country, genres, styles, notes and tracklist ---------- */
  function openDiscogsDetails(releaseId, fromPick) {
    const A = window.FileCraftAlbums;
    if (!A || typeof A.discogsRelease !== 'function') return;
    const d = { releaseId: String(releaseId || ''), step: 'busy', details: null, images: 0, retry: '', error: '', cfg: null, fromPick: !!fromPick };
    state.discogsDetails = d;
    renderDiscogsDetails();
    (async () => {
      const r = await A.discogsRelease(d.releaseId, { token: albumDiscogsToken(), onRetry: (info) => { if (state.discogsDetails !== d || d.step !== 'busy') return; d.retry = retryText(info); renderDiscogsDetails(); } });
      if (state.discogsDetails !== d) return;
      if (!r || !r.ok) { d.step = 'error'; d.error = (r && r.error) || 'Discogs gave no release.'; renderDiscogsDetails(); return; }
      d.details = r.details || null;
      d.images = (r.images || []).length;
      d.step = 'done';
      renderDiscogsDetails();
    })();
  }
  /* Close the details dialog; when it came from the "What do you want to use?" picker, go back to the picker. */
  function albumDetailsBack() {
    const p = state.albumPick;
    state.discogsDetails = null;
    state.mbDetails = null;
    if (p && p.cfg) { p.cfg.html = albumPickDialogHTML(p); openDialog(p.cfg); return; }
    closeDialog();
  }
  /* ---------- MusicBrainz release details: label, catalog number, country, date, genres and tracklist ---------- */
  function openMbDetails(mbid, fromPick) {
    const A = window.FileCraftAlbums;
    if (!A || typeof A.mbRelease !== 'function') return;
    const d = { mbid: String(mbid || ''), step: 'busy', details: null, retry: '', error: '', cfg: null, fromPick: !!fromPick };
    state.mbDetails = d;
    renderMbDetails();
    (async () => {
      const r = await A.mbRelease(d.mbid, { onRetry: (info) => { if (state.mbDetails !== d || d.step !== 'busy') return; d.retry = retryText(info); renderMbDetails(); } });
      if (state.mbDetails !== d) return;
      if (!r || !r.ok) { d.step = 'error'; d.error = (r && r.error) || 'MusicBrainz gave no release.'; renderMbDetails(); return; }
      d.details = r; d.step = 'done';
      renderMbDetails();
    })();
  }
  function renderMbDetails() {
    const d = state.mbDetails;
    if (!d) return;
    const dt = d.details || {};
    let html = '', buttons = [];
    const closeBtn = { label: d.fromPick && state.albumPick ? 'Back to results' : 'Close', primary: true, act: d.fromPick && state.albumPick ? albumDetailsBack : closeDialog };
    const sub = dt.artist && dt.title ? (dt.artist + ' — ' + dt.title) : 'Release ' + d.mbid;
    if (d.step === 'busy') {
      html = '<p id="fc-mb-busy">' + esc(d.retry || 'Loading the release details from MusicBrainz…') + '</p>';
      buttons = [{ label: 'Loading…' }];
    } else if (d.step === 'error') {
      html = '<div class="fc-rename-err">' + esc(d.error) + '</div><p class="fc-dim">MusicBrainz release details need the release id from a MusicBrainz result. Try the lookup again.</p>';
      buttons = [closeBtn];
    } else {
      const rows = [];
      const add = (k, v) => { if (v) rows.push('<dt>' + esc(k) + '</dt><dd>' + v + '</dd>'); };
      add('Title', '<strong>' + esc(dt.title || '') + '</strong>');
      add('Artist', esc(dt.artist || ''));
      add('Label', esc(dt.label || ''));
      add('Catalog number', esc(dt.catno || ''));
      add('Type', esc(dt.type || ''));
      add('Country', esc(dt.country || ''));
      add('Released', esc([dt.date, dt.year ? String(dt.year) : ''].filter(Boolean).join(' · ')));
      add('Genres', esc(dt.genres || ''));
      add('MusicBrainz', dt.id ? '<a href="https://musicbrainz.org/release/' + esc(dt.id) + '" target="_blank" rel="noopener">https://musicbrainz.org/release/' + esc(dt.id) + '</a>' : '');
      html = '<dl class="fc-facts">' + rows.join('') + '</dl>';
      const tr = dt.tracks || [];
      if (tr.length) {
        html += '<h4>Tracklist (' + tr.length + ')</h4><table class="fc-tagtable fc-dg-tracks"><thead><tr><th>Disc</th><th>#</th><th>Title</th><th>Artist</th><th>Length</th></tr></thead><tbody>';
        tr.forEach((x) => {
          html += '<tr><td>' + esc(String(x.disc || 1)) + '</td><td>' + esc(x.numberText || String(x.number || '')) + '</td><td>' + esc(x.title || '') + '</td><td>' + esc(x.artist || '') + '</td><td>' + esc(x.length ? msText(x.length) : '') + '</td></tr>';
        });
        html += '</tbody></table>';
      } else html += '<p class="fc-dim">MusicBrainz has no tracklist for this release.</p>';
      html += '<p class="fc-dim">Only the release id went to MusicBrainz. Nothing changed on disk.</p>';
      buttons = [closeBtn];
    }
    const cfg = { title: 'MusicBrainz release details', sub: sub, html: html, msg: '', buttons: buttons, wide: true };
    d.cfg = cfg; state.dialog = cfg; openDialog(cfg);
  }
  function renderDiscogsDetails() {
    const d = state.discogsDetails;
    if (!d) return;
    const dt = d.details || {};
    let html = '', buttons = [];
    const closeBtn = { label: d.fromPick && state.albumPick ? 'Back to results' : 'Close', primary: true, act: d.fromPick && state.albumPick ? albumDetailsBack : closeDialog };
    const sub = dt.artist && dt.title ? (dt.artist + ' — ' + dt.title) : 'Release ' + d.releaseId;
    if (d.step === 'busy') {
      html = '<p id="fc-dg-busy">' + esc(d.retry || 'Loading the release details from Discogs…') + '</p>';
      buttons = [{ label: 'Loading…' }];
    } else if (d.step === 'error') {
      html = '<div class="fc-rename-err">' + esc(d.error) + '</div><p class="fc-dim">Discogs release details need your free personal token. Set Source to Discogs in Album names, paste the token and select Save token, then try again.</p>';
      buttons = [closeBtn];
    } else {
      const rows = [];
      const add = (k, v) => { if (v) rows.push('<dt>' + esc(k) + '</dt><dd>' + v + '</dd>'); };
      add('Title', '<strong>' + esc(dt.title || '') + '</strong>');
      add('Artist', esc(dt.artist || ''));
      add('Label', esc(dt.label || ''));
      add('Catalog number', esc(dt.catno || ''));
      add('Format', esc((dt.formats || []).join(' · ')));
      add('Country', esc(dt.country || ''));
      add('Released', esc([dt.released, dt.year ? String(dt.year) : ''].filter(Boolean).join(' · ')));
      add('Genres', esc(dt.genres || ''));
      add('Styles', esc(dt.styles || ''));
      add('Cover images', d.images ? d.images + ' image' + (d.images === 1 ? '' : 's') + ' on Discogs' : '');
      add('Discogs', dt.url ? '<a href="' + esc(dt.url) + '" target="_blank" rel="noopener">' + esc(dt.url) + '</a>' : '');
      html = '<dl class="fc-facts">' + rows.join('') + '</dl>';
      if (dt.notes) html += '<div class="fc-dg-notes"><b>Notes</b><div class="fc-dim">' + esc(dt.notes) + '</div></div>';
      const tr = dt.tracks || [];
      if (tr.length) {
        html += '<h4>Tracklist (' + tr.filter((x) => !x.heading).length + ')</h4><table class="fc-tagtable fc-dg-tracks"><thead><tr><th>#</th><th>Title</th><th>Artist</th><th>Length</th></tr></thead><tbody>';
        tr.forEach((x) => {
          if (x.heading) html += '<tr><td class="fc-dim">' + esc(x.position || '') + '</td><td colspan="3"><strong>' + esc(x.title || '') + '</strong></td></tr>';
          else html += '<tr><td>' + esc(x.position || '') + '</td><td>' + esc(x.title || '') + '</td><td>' + esc((x.artists || []).join(', ')) + '</td><td>' + esc(x.duration || '') + '</td></tr>';
        });
        html += '</tbody></table>';
      } else html += '<p class="fc-dim">Discogs has no tracklist for this release.</p>';
      html += '<p class="fc-dim">Only the release id and your Discogs token went to Discogs. Nothing changed on disk.</p>';
      buttons = [closeBtn];
    }
    const cfg = { title: 'Discogs release details', sub: sub, html: html, msg: '', buttons: buttons, wide: true };
    d.cfg = cfg; state.dialog = cfg; openDialog(cfg);
  }
  function albumCoverBack() {
    const cov = state.albumCover, ctx = cov && cov.ctx;
    state.albumCover = null; state.albumCoverCfg = null;
    const entry = ctx ? state.entries.find((x) => x.id === ctx.entryId) : null;
    if (ctx && entry) { openAlbumFolderDialog(entry, ctx.node); return; }
    closeDialog();
  }
  function albumCoverNext() {
    const cov = state.albumCover;
    if (!cov || cov.step !== 'pick') return;
    cov.error = '';
    cov.step = 'confirm';
    renderAlbumCoverPicker();
  }
  async function runAlbumCoverWrite() {
    const Tw = window.FileCraftTagWrite, A = window.FileCraftAlbums, cov = state.albumCover, ctx = cov && cov.ctx;
    if (!Tw || !A || !cov || !ctx || cov.busy) return;
    const files = albumCoverFiles(ctx), dir = ctx.node.handle;
    cov.step = 'working'; cov.busy = true; cov.error = '';
    renderAlbumCoverPicker();
    const res = { done: [], errors: [] };
    let fatal = '';
    try {
      if (!dir) throw new Error('This folder has no directory handle with edit access. Drop the folder in FileCraft again and keep Allow when the browser asks for edit access. Nothing changed.');
      let perm = 'granted';
      try {
        if (typeof dir.queryPermission === 'function') perm = await dir.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted' && typeof dir.requestPermission === 'function') perm = await dir.requestPermission({ mode: 'readwrite' });
      } catch (e) { perm = 'denied'; }
      if (perm !== 'granted') throw new Error('FileCraft does not have edit access to this folder. Allow edit access, then try again. Nothing changed.');
      const url = cov.amazonUrl || A.caaImageUrl(cov.images[cov.sel], cov.size);
      let bytes = null, mime = '';
      try {
        const resp = await fetch(url, { headers: { Accept: 'image/*' } });
        if (!resp.ok) throw new Error('The cover image download answered with HTTP ' + resp.status + '.');
        bytes = new Uint8Array(await resp.arrayBuffer());
        mime = (resp.headers && resp.headers.get && resp.headers.get('content-type')) || '';
      } catch (e) { throw new Error('Could not download the cover image: ' + ((e && e.message) || String(e))); }
      if (!bytes || !bytes.length) throw new Error('The cover image download is empty.');
      const info = Tw.imageInfo(bytes, /^image\//i.test(mime) ? mime : '');
      if (!info.mime || !/^image\//.test(info.mime)) throw new Error('The downloaded file is not a JPEG or PNG image.');
      if (info.width < 16 || info.height < 16) throw new Error('The image link gave a ' + info.width + '×' + info.height + ' pixel placeholder, not a cover. On the Amazon page, right-click the cover image, choose Copy image address, and paste that link instead.');
      const cover = { bytes: bytes, mime: info.mime };
      const run = await undoStart({ kind: 'save', source: 'tag', dirName: ctx.node.name, dirHandle: dir, label: 'Album cover' });
      for (const it of files) {
        try {
          const fh = await dir.getFileHandle(it.name, { create: false });
          const f = await fh.getFile();
          const old = new Uint8Array(await f.arrayBuffer());
          const oldTags = A.parseTags(old);
          let oldCover = null;
          try { const oc = Tw.readCover(old); if (oc.ok && oc.cover) oldCover = { bytes: oc.cover.bytes, mime: oc.cover.mime }; } catch (e0) { oldCover = null; }
          const r = Tw.setCover(old, cover);
          if (!r.ok) throw new Error(r.error || 'This file type cannot hold a cover image.');
          const w = await fh.createWritable(); await w.write(r.bytes); await w.close();
          if (run) await run.add({ name: it.name, oldTags: oldTags, oldCover: oldCover, coverChanged: true });
          res.done.push(it.name);
        } catch (e) { res.errors.push(it.name + ': ' + ((e && e.message) || String(e))); }
      }
      await undoPush(run);
    } catch (e) { fatal = (e && e.message) || String(e); }
    cov.busy = false;
    if (fatal) { cov.error = fatal; cov.step = 'confirm'; renderAlbumCoverPicker(); return; }
    cov.result = res;
    cov.step = 'done';
    clearFolderCoverCache(ctx.node);
    for (const f of ctx.node.files || []) if (f && f.file) coverFileCache.delete(f.file);
    ctx.node.loaded = false; ctx.node._albumItems = null; ctx.node._tagsDone = false; ctx.node._tagsBusy = false; ctx.node.error = '';
    try { await loadFolderNode(ctx.node); } catch (e) { /* shown on the next open */ }
    renderMain();
    if (state.albumCover === cov) renderAlbumCoverPicker();
  }

  /* ---------- Album names: copy all names, rename preview, choice picker, confirmation, renaming on disk ---------- */
  function albumFolderCombinedNames(ctx) {
    const A = window.FileCraftAlbums;
    if (!A || !ctx) return [];
    const out = [];
    ctx.items.forEach((it) => {
      let nm = '';
      if (it.kind === 'file' && (it.guess || {}).title) nm = A.trackLevelName(it);
      if (!nm) nm = it.kind === 'folder' ? A.folderLevelName(it) : A.albumNameFor(it);
      if (nm) out.push(nm);
    });
    return out;
  }
  function albumFolderCopyAll() {
    const ctx = state.albumFolder;
    if (!ctx) return;
    const names = albumFolderCombinedNames(ctx);
    if (!names.length) { toast('This folder has no combined names to copy.'); return; }
    const text = names.join('\n');
    const ok = () => toast('Copied ' + names.length + ' name' + (names.length === 1 ? '' : 's') + '. One name on each line.');
    const fail = () => toast('Copy failed.');
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(ok, fail); return; }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select();
      const yes = document.execCommand('copy');
      ta.remove();
      if (yes) ok(); else fail();
    } catch (e) { fail(); }
  }
  function albumRenameRows(ctx) {
    const A = window.FileCraftAlbums, rows = [];
    (ctx.items || []).forEach((it) => {
      const newName = A.renameNameFor(it);
      if (newName && newName !== it.name) rows.push({ oldName: it.name, newName: newName, kind: it.kind, on: true });
    });
    return rows;
  }
  function albumRenameCount(r) { return (r && r.rows ? r.rows : []).filter((x) => x.on).length; }
  function albumRenameStepHTML(r) {
    if (r.step === 'pick') {
      const n = albumRenameCount(r);
      let out = '<div class="fc-album-bar fc-album-foldbar"><span class="fc-dim" id="fc-rename-count">' + n + ' of ' + r.rows.length + ' names selected.</span><span class="fc-album-item-act"><button class="btn sm" type="button" data-action="album-rename-all">All</button><button class="btn sm" type="button" data-action="album-rename-none">None</button></span></div>';
      out += '<p>These names are different in this folder. Untick a name to keep it as it is. Nothing is changed until you select <strong>Yes</strong> on the next step.</p><div class="fc-rename-list">';
      r.rows.forEach((x, i) => {
        out += '<label class="fc-rename-row"><input type="checkbox" data-rename-row="' + i + '"' + (x.on ? ' checked' : '') + '><span class="fc-chip sm" style="--k:' + (x.kind === 'folder' ? '#8a6d1f' : '#57534e') + '">' + (x.kind === 'folder' ? 'DIR' : 'FILE') + '</span><span class="fc-rename-old">' + esc(x.oldName) + '</span><span class="fc-rename-arrow" aria-hidden="true">→</span><span class="fc-rename-new">' + esc(x.newName) + '</span></label>';
      });
      out += '</div>';
      return out;
    }
    if (r.step === 'confirm') {
      const on = r.rows.filter((x) => x.on);
      let out = '<p><strong>Change ' + on.length + ' name' + (on.length === 1 ? '' : 's') + ' on disk in "' + esc(r.folderName) + '"?</strong></p><p class="fc-dim">This renames the folders and files on your disk. ' + undoNote() + '</p><ul class="fc-rename-confirm">';
      on.forEach((x) => { out += '<li>' + esc(x.oldName) + ' → <strong>' + esc(x.newName) + '</strong></li>'; });
      out += '</ul>';
      return out;
    }
    if (r.step === 'busy') { const n = albumRenameCount(r); return '<p>Renaming ' + n + ' item' + (n === 1 ? '' : 's') + ' on disk…</p>'; }
    if (r.step === 'done') {
      const res = r.result || { done: [], errors: [] };
      let out = r.undone ? '<p><strong>Undone: ' + res.done.length + ' put back</strong>' + (res.errors.length ? ', ' + res.errors.length + ' not put back.' : '.') + '</p>'
        : '<p><strong>' + res.done.length + ' renamed</strong>' + (res.errors.length ? ', ' + res.errors.length + ' not renamed.' : '.') + '</p>';
      if (res.done.length) { out += '<ul class="fc-rename-done">'; res.done.forEach((x) => { out += '<li>✓ ' + esc(x.oldName) + ' → <strong>' + esc(x.newName) + '</strong></li>'; }); out += '</ul>'; }
      if (res.errors.length) { out += '<ul class="fc-rename-err">'; res.errors.forEach((x) => { out += '<li>✗ ' + esc(x) + '</li>'; }); out += '</ul>'; }
      return out;
    }
    return '';
  }
  function renderAlbumRename() {
    const r = state.albumRename;
    if (!r) return;
    const n = albumRenameCount(r);
    const cfg = {
      title: r.step === 'done' ? 'Rename result' : (r.step === 'confirm' ? 'Confirm rename on disk' : 'Rename preview'),
      sub: 'Folder "' + r.node.name + '"',
      html: albumRenameStepHTML(r), msg: '', buttons: [], wide: true,
    };
    if (r.step === 'pick') cfg.buttons = [{ label: 'Cancel', act: closeAlbumRenameDialog }, { label: 'Next: confirm (' + n + ')', primary: true, act: albumRenameNext }];
    else if (r.step === 'confirm') cfg.buttons = [{ label: 'Back', act: albumRenameBack }, { label: 'Yes, rename ' + n + ' item' + (n === 1 ? '' : 's'), primary: true, act: albumRenameRun }];
    else if (r.step === 'busy') cfg.buttons = [{ label: 'Renaming…' }];
    else {
      cfg.buttons = [{ label: 'Close', primary: true, act: closeAlbumRenameDialog }];
      if (!r.undone && r.result && r.result.done.length) cfg.buttons.unshift({ label: 'Undo rename', act: albumRenameUndo });
    }
    r.cfg = cfg;
    openDialog(cfg);
  }
  function albumRenameSyncPick() {
    const r = state.albumRename;
    if (!r || r.step !== 'pick') return;
    const n = albumRenameCount(r);
    const cnt = $('fc-rename-count');
    if (cnt) cnt.textContent = n + ' of ' + r.rows.length + ' names selected.';
    const b = document.querySelector('#fc-dialog-acts [data-dialog-act="1"]');
    if (b) b.textContent = 'Next: confirm (' + n + ')';
  }
  function albumRenameSetAll(on) {
    const r = state.albumRename;
    if (!r || r.step !== 'pick') return;
    r.rows.forEach((x) => { x.on = !!on; });
    document.querySelectorAll('#fc-dialog-body input[data-rename-row]').forEach((el) => { el.checked = !!on; });
    albumRenameSyncPick();
  }
  function albumRenameNext() {
    const r = state.albumRename;
    if (!r || r.step !== 'pick') return;
    if (!albumRenameCount(r)) { toast('Tick at least one name to rename.'); return; }
    r.step = 'confirm';
    renderAlbumRename();
  }
  function albumRenameBack() {
    const r = state.albumRename;
    if (!r || r.step !== 'confirm') return;
    r.step = 'pick';
    renderAlbumRename();
  }
  async function albumRenameRefresh(r) {
    const node = r && r.node;
    if (!node || !node.handle) return;
    node.loaded = false; node._albumItems = null; node.error = '';
    try { await loadFolderNode(node); } catch (e) { /* shown on the next open */ }
  }
  async function albumRenameRun() {
    const A = window.FileCraftAlbums, r = state.albumRename;
    if (!A || !r || r.step !== 'confirm') return;
    const dir = r.node && r.node.handle;
    const on = r.rows.filter((x) => x.on).map((x) => ({ oldName: x.oldName, newName: x.newName, kind: x.kind }));
    if (!dir || !on.length) { r.step = 'pick'; renderAlbumRename(); toast('Nothing was renamed.'); return; }
    await albumRenameApply(r, on);
  }
  async function albumRenameUndo() {
    const r = state.albumRename;
    if (!r || r.step !== 'done' || r.undone || !r.undoId) return;
    r.step = 'busy';
    renderAlbumRename();
    const res = await undoHere(r.undoId);
    r.undone = res.done.length > 0;
    r.result = { done: res.done.length ? res.done : r.result.done, errors: res.errors };
    r.step = 'done';
    if (res.done.length) { await albumRenameRefresh(r); renderSidebar(); }
    if (state.albumRename === r) renderAlbumRename(); else render();
  }
  async function albumRenameApply(r, on) {
    const A = window.FileCraftAlbums, dir = r.node.handle;
    r.step = 'busy';
    renderAlbumRename();
    let result = { done: [], errors: [] };
    const run = await undoStart({ kind: 'names', source: 'album', label: 'Album names: rename folders and files', dirName: r.folderName, dirHandle: dir, levels: { key: ALBUM_LEVELS_KEY, base: r.baseKey || '' } }, on);
    try { result = await A.renameEntriesInDir(dir, on); }
    catch (e) { result = { done: [], errors: [((e && e.message) || String(e))] }; }
    const kept = run ? await run.end(result.done) : null;
    r.undoId = kept ? kept.id : '';
    r.result = result;
    r.step = 'done';
    if (result.done.length) {
      /* Keep the saved folder levels: move the keys of every renamed folder (and the keys below it) to its new name. */
      const all = albumLevelsAll(), next = A.renameLevels(all, r.baseKey || '', result.done);
      if (JSON.stringify(next) !== JSON.stringify(all)) { try { localStorage.setItem(ALBUM_LEVELS_KEY, JSON.stringify(next)); } catch (e2) { /* ignore */ } }
      await albumRenameRefresh(r);
      renderSidebar();
    }
    if (state.albumRename === r) renderAlbumRename(); else render();
  }
  function closeAlbumRenameDialog() {
    const r = state.albumRename;
    state.albumRename = null;
    closeDialog();
    const entry = r && state.entries.find((x) => x.id === r.entryId);
    if (r && entry && r.node) openAlbumFolderDialog(entry, r.node);
  }

  /* ---------- Album names: move audio files into a layout tree (Build 104) ---------- */
  const MOVE_MASK_KEY = 'fc.moveMask.v1';
  const MOVE_DEFAULT_MASK = '%albumartist%/(%year%) - %album%/%disc%-$num(%track%,2) %title%';
  function albumMoveDefaultMask() { try { return String(localStorage.getItem(MOVE_MASK_KEY) || '').trim() || MOVE_DEFAULT_MASK; } catch (e) { return MOVE_DEFAULT_MASK; } }
  function albumMoveSaveMask(mask) { try { localStorage.setItem(MOVE_MASK_KEY, String(mask || '').trim().slice(0, 400)); } catch (e) { /* ignore */ } }
  /* A path from namesFromMask that is safe to move to: folder parts only, no . or .. and no bad characters. */
  function albumMoveSafePath(p) {
    const s = String(p || '');
    if (!s) return '';
    const parts = s.split('/');
    for (const part of parts) {
      if (!part || part === '.' || part === '..' || /[\\:*?"<>|\u0000-\u001f]/.test(part)) return '';
    }
    return parts.join('/');
  }
  /* New path (from the folder opened in FileCraft) for one audio file row with the layout mask. Uses the values shown in
     the Album names dialog (lookup result, folder levels above) and the tag cells of the file. */
  function albumMovePath(mask, it) {
    const A = window.FileCraftAlbums, Tw = window.FileCraftTagWrite;
    if (!A || !Tw || typeof Tw.namesFromMask !== 'function') return '';
    const ext = (String((it && it.name) || '').match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
    const tags = typeof A.layoutTagsFor === 'function' ? A.layoutTagsFor(it) : Object.assign({}, (it && it.tags) || {}, (it && it.guess) || {});
    return albumMoveSafePath(Tw.namesFromMask(mask, tags, ext));
  }
  function albumMoveRows(st, mask) {
    const rows = [], seen = {};
    (st.items || []).forEach((it, i) => {
      if (!it || it.kind !== 'file') return;
      const nn = albumMovePath(mask, it);
      if (!nn) return;
      const oldRel = st.relDir ? st.relDir + '/' + it.name : it.name;
      if (nn === oldRel) return;
      const key = nn.toLowerCase();
      const dup = !!seen[key];
      if (!dup) seen[key] = true;
      rows.push({ oldName: oldRel, newName: nn, fileName: it.name, kind: 'file', on: !dup, dup: dup, index: i });
    });
    return rows;
  }
  function albumMoveCount(r) { return (r && r.rows ? r.rows : []).filter((x) => x.on).length; }
  async function openAlbumMove() {
    const A = window.FileCraftAlbums, Tw = window.FileCraftTagWrite, ctx = state.albumFolder;
    if (!A || !Tw || !ctx || ctx.running) return;
    if (!(ctx.items || []).some((it) => it && it.kind === 'file')) { toast('This folder has no audio files to move.'); return; }
    const entry = state.entries.find((x) => x.id === ctx.entryId);
    if (!entry) return;
    if ((ctx.items || []).some((it) => it && it.kind === 'file' && it.tags === undefined)) { toast('Reading the tags…'); try { await albumFolderFillTags(ctx); } catch (e) { /* use the tags that are there */ } }
    const nodes = levelChainNodes(entry, ctx.node);
    const base = nodes[0] || ctx.node;
    const relDir = nodes.slice(1).map((n) => n.name).join('/');
    state.albumMove = { entryId: ctx.entryId, node: ctx.node, items: ctx.items, base: base, baseName: base.name, relDir: relDir, mask: albumMoveDefaultMask(), rows: [], step: 'layout', result: null, msg: '', cfg: null };
    state.albumFolder = null;
    renderAlbumMove();
  }
  function albumMoveStepHTML(r) {
    if (r.step === 'layout') {
      let out = '<p>Move the audio files from <strong>' + esc(r.relDir || r.baseName) + '</strong> into a layout tree in <strong>' + esc(r.baseName) + '</strong>.</p>' +
        '<div class="fc-album-srcbar"><label for="fc-move-preset">Layout</label><select id="fc-move-preset" aria-label="Layout">' + tagLayoutOptionsHTML(r.mask, 'Choose a saved layout…') + '</select></div>' +
        '<div class="fc-album-srcbar"><label for="fc-move-mask">Layout mask</label><input id="fc-move-mask" value="' + esc(r.mask) + '" placeholder="%albumartist%/(%year%) - %album%/$num(%track%,2) - %title%" autocomplete="off" spellcheck="false"></div>' +
        '<div class="fc-dim">New paths start inside the folder you opened in FileCraft: <strong>' + esc(r.baseName) + '</strong>. Do not write that folder name again at the start of the mask. A / makes a folder: each part is a folder name and the last part is the file name. Tokens use the values in the Album names dialog (lookup results and the folder levels above) and the tag cells of the file: %quality% is Lossless or Lossy from the file type, %format% is the file type in capitals. Only the audio files directly in this folder move. Folders that are already there stay where they are. FileCraft does not overwrite a file.</div>';
      if (r.msg) out += '<div class="fc-rename-err">' + esc(r.msg) + '</div>';
      return out;
    }
    if (r.step === 'pick') {
      const n = albumMoveCount(r);
      let out = '<div class="fc-album-bar fc-album-foldbar"><span class="fc-dim" id="fc-move-count">' + n + ' of ' + r.rows.length + ' file' + (r.rows.length === 1 ? '' : 's') + ' selected.</span><span class="fc-album-item-act"><button class="btn sm" type="button" data-action="album-move-all">All</button><button class="btn sm" type="button" data-action="album-move-none">None</button></span></div>';
      out += '<p>These files get a new path from the layout mask <code>' + esc(r.mask) + '</code>. Untick a file to keep it where it is. Nothing is changed until you select <strong>Yes</strong> on the next step.</p><div class="fc-rename-list">';
      r.rows.forEach((x, i) => {
        out += '<label class="fc-rename-row"><input type="checkbox" data-move-row="' + i + '"' + (x.on ? ' checked' : '') + '><span class="fc-chip sm" style="--k:#57534e">FILE</span><span class="fc-rename-old">' + esc(x.oldName) + '</span><span class="fc-rename-arrow" aria-hidden="true">→</span><span class="fc-rename-new">' + esc(x.newName) + '</span>' + (x.dup ? ' <span class="fc-move-dup">Same new path as another file</span>' : '') + '</label>';
      });
      out += '</div>';
      if (r.msg) out += '<div class="fc-rename-err">' + esc(r.msg) + '</div>';
      return out;
    }
    if (r.step === 'confirm') {
      const on = r.rows.filter((x) => x.on);
      let out = '<p><strong>Move ' + on.length + ' file' + (on.length === 1 ? '' : 's') + ' into the layout in "' + esc(r.baseName) + '"?</strong></p><p class="fc-dim">FileCraft makes the new folders and moves the files on your disk. Folders that are already there stay where they are. Old folders that become empty stay on disk. A file is never overwritten: if a file with the new name is already there, that file is not moved. ' + undoNote() + '</p><ul class="fc-rename-confirm">';
      on.forEach((x) => { out += '<li>' + esc(x.oldName) + ' → <strong>' + esc(x.newName) + '</strong></li>'; });
      out += '</ul>';
      return out;
    }
    if (r.step === 'busy') { const n = albumMoveCount(r); return '<p>Moving ' + n + ' file' + (n === 1 ? '' : 's') + ' into the layout…</p>'; }
    if (r.step === 'done') {
      const res = r.result || { done: [], errors: [] };
      let out = r.undone ? '<p><strong>Undone: ' + res.done.length + ' moved back</strong>' + (res.errors.length ? ', ' + res.errors.length + ' not moved back.' : '.') + ' Folders made by the move stay on disk.</p>'
        : '<p><strong>' + res.done.length + ' moved</strong>' + (res.errors.length ? ', ' + res.errors.length + ' not moved.' : '.') + '</p>';
      if (res.done.length) { out += '<ul class="fc-rename-done">'; res.done.forEach((x) => { out += '<li>✓ ' + esc(x.oldName) + ' → <strong>' + esc(x.newName) + '</strong></li>'; }); out += '</ul>'; }
      if (res.errors.length) { out += '<ul class="fc-rename-err">'; res.errors.forEach((x) => { out += '<li>✗ ' + esc(x) + '</li>'; }); out += '</ul>'; }
      return out;
    }
    return '';
  }
  function renderAlbumMove() {
    const r = state.albumMove;
    if (!r) return;
    const n = albumMoveCount(r);
    const cfg = {
      title: r.step === 'done' ? 'Move result' : (r.step === 'confirm' ? 'Confirm move on disk' : (r.step === 'pick' ? 'Move preview' : 'Move into layout')),
      sub: 'Folder "' + r.node.name + '"', html: albumMoveStepHTML(r), msg: '', buttons: [], wide: true,
    };
    if (r.step === 'layout') cfg.buttons = [{ label: 'Cancel', act: closeAlbumMove }, { label: 'Preview', primary: true, act: albumMovePreview }];
    else if (r.step === 'pick') cfg.buttons = [{ label: 'Back', act: albumMoveBack }, { label: 'Next: confirm (' + n + ')', primary: true, act: albumMoveNext }];
    else if (r.step === 'confirm') cfg.buttons = [{ label: 'Back', act: albumMoveBack }, { label: 'Yes, move ' + n + ' file' + (n === 1 ? '' : 's'), primary: true, act: albumMoveRun }];
    else if (r.step === 'busy') cfg.buttons = [{ label: 'Moving…' }];
    else {
      cfg.buttons = [{ label: 'Close', primary: true, act: closeAlbumMove }];
      if (!r.undone && r.result && r.result.done.length) cfg.buttons.unshift({ label: 'Undo move', act: albumMoveUndo });
    }
    r.cfg = cfg;
    openDialog(cfg);
  }
  function albumMoveSyncPick() {
    const r = state.albumMove;
    if (!r || r.step !== 'pick') return;
    const n = albumMoveCount(r);
    const cnt = $('fc-move-count');
    if (cnt) cnt.textContent = n + ' of ' + r.rows.length + ' file' + (r.rows.length === 1 ? '' : 's') + ' selected.';
    const b = document.querySelector('#fc-dialog-acts [data-dialog-act="1"]');
    if (b) b.textContent = 'Next: confirm (' + n + ')';
  }
  function albumMoveSetAll(on) {
    const r = state.albumMove;
    if (!r || r.step !== 'pick') return;
    r.rows.forEach((x) => { x.on = !!on && !x.dup; });
    document.querySelectorAll('#fc-dialog-body input[data-move-row]').forEach((el) => { const row = r.rows[Number(el.dataset.moveRow)]; el.checked = !!(row && row.on); });
    albumMoveSyncPick();
  }
  function albumMovePreview() {
    const A = window.FileCraftAlbums, Tw = window.FileCraftTagWrite, r = state.albumMove;
    if (!A || !Tw || !r) return;
    const inp = $('fc-move-mask');
    const mask = String((inp && inp.value) || r.mask || '').trim();
    r.mask = mask;
    if (!mask) { r.msg = 'Type a layout mask first, for example %albumartist%/(%year%) - %album%/$num(%track%,2) - %title%.'; renderAlbumMove(); return; }
    const rows = albumMoveRows(r, mask);
    if (!rows.length) { r.msg = 'No audio file in this folder would get a new path with this mask. Check the mask and the tag cells.'; renderAlbumMove(); return; }
    r.rows = rows; r.msg = ''; r.step = 'pick';
    albumMoveSaveMask(mask);
    renderAlbumMove();
  }
  function albumMoveNext() {
    const r = state.albumMove;
    if (!r || r.step !== 'pick') return;
    if (!albumMoveCount(r)) { toast('Tick at least one file to move.'); return; }
    r.step = 'confirm';
    renderAlbumMove();
  }
  function albumMoveBack() {
    const r = state.albumMove;
    if (!r) return;
    if (r.step === 'confirm') { r.step = 'pick'; renderAlbumMove(); return; }
    if (r.step === 'pick') { r.step = 'layout'; renderAlbumMove(); }
  }
  function resetFolderNodeCache(node) {
    if (!node) return;
    node.loaded = false; node._albumItems = null; node._tagsDone = false; node._tagsBusy = false; node.error = '';
    (node.dirs || []).forEach((d) => { if (d && (d.loaded || d.dirs)) resetFolderNodeCache(d); });
  }
  async function albumMoveRun() {
    const Tw = window.FileCraftTagWrite, r = state.albumMove;
    if (!Tw || !r || r.step !== 'confirm') return;
    const on = r.rows.filter((x) => x.on).map((x) => ({ oldName: x.oldName, newName: x.newName }));
    if (!on.length) { r.step = 'pick'; renderAlbumMove(); toast('Nothing was moved.'); return; }
    let dir = r.base && r.base.handle;
    if (!dir) {
      if (typeof window.showDirectoryPicker !== 'function') {
        r.result = { done: [], errors: ['This folder has no directory handle with edit access, so FileCraft cannot move its files. Use Chrome or Edge, drop the folder in FileCraft, and keep Allow when the browser asks for edit access. Nothing changed.'] };
        r.step = 'done'; renderAlbumMove(); return;
      }
      let handle = null;
      try { handle = await window.showDirectoryPicker({ id: 'filecraft-album-move', mode: 'readwrite' }); }
      catch (e) { toast(e && e.name === 'AbortError' ? 'No folder picked. Nothing changed.' : 'Could not open the folder picker: ' + ((e && e.message) || String(e))); return; }
      if (!handle || handle.kind !== 'directory') { toast('Pick a folder, not a file. Nothing changed.'); return; }
      if (String(handle.name || '').toLowerCase() !== String(r.baseName || '').toLowerCase()) { toast('Pick the folder "' + r.baseName + '" again. You picked "' + (handle.name || '?') + '". Nothing changed.'); return; }
      r.base.handle = handle;
      dir = handle;
    }
    let perm = 'granted';
    try {
      if (typeof dir.queryPermission === 'function') perm = await dir.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted' && typeof dir.requestPermission === 'function') perm = await dir.requestPermission({ mode: 'readwrite' });
    } catch (e) { perm = 'denied'; }
    if (perm !== 'granted') {
      r.result = { done: [], errors: ['FileCraft does not have edit access to "' + r.baseName + '". Allow edit access when the browser asks, then try again. Nothing changed.'] };
      r.step = 'done'; renderAlbumMove(); return;
    }
    await albumMoveApply(r, dir, on);
  }
  async function albumMoveUndo() {
    const r = state.albumMove;
    if (!r || r.step !== 'done' || r.undone || !r.undoId) return;
    r.step = 'busy'; renderAlbumMove();
    const res = await undoHere(r.undoId);
    r.undone = res.done.length > 0;
    r.result = { done: res.done.length ? res.done : r.result.done, errors: res.errors };
    r.step = 'done';
    if (res.done.length) await albumMoveRefresh(r);
    if (state.albumMove === r) renderAlbumMove();
  }
  async function albumMoveRefresh(r) {
    resetFolderNodeCache(r.base);
    r.node.loaded = false; r.node._albumItems = null; r.node.error = '';
    try { await loadFolderNode(r.node); } catch (e) { /* shown on the next open */ }
    renderSidebar();
  }
  async function albumMoveApply(r, dir, on) {
    const Tw = window.FileCraftTagWrite;
    r.step = 'busy'; r.msg = ''; renderAlbumMove();
    const done = [], errors = [];
    const run = await undoStart({ kind: 'move', source: 'album', label: 'Move into layout', dirName: r.baseName, dirHandle: dir }, on);
    for (const x of on) {
      try { await Tw.moveFileInDir(dir, x.oldName, x.newName); done.push(x); }
      catch (e) { errors.push(x.oldName + ': ' + ((e && e.message) || String(e))); }
    }
    const kept = run ? await run.end(done) : null;
    r.undoId = kept ? kept.id : '';
    r.result = { done: done, errors: errors };
    r.step = 'done';
    if (done.length) await albumMoveRefresh(r);
    if (state.albumMove === r) renderAlbumMove();
  }
  function closeAlbumMove() {
    const r = state.albumMove;
    const entry = r && state.entries.find((x) => x.id === r.entryId);
    state.albumMove = null;
    closeDialog();
    if (!r || !entry) return;
    const moved = r.result && r.result.done ? r.result.done.length : 0;
    const left = ((r.node.dirs || []).length) + ((r.node.files || []).filter((f) => ALBUM_EXTS.test(f.name)).length);
    if (moved && !left) { toast('Moved ' + moved + ' file' + (moved === 1 ? '' : 's') + ' into the layout. Open the new folders in the tree to see them.'); renderSidebar(); return; }
    openAlbumFolderDialog(entry, r.node);
  }

  /* ---------- Layout folder names dialog: your own exact folder names guessed as Layout folder (keep) (Build 104) ---------- */
  function layoutNamesDialogHTML() {
    const ln = state.layoutNames;
    if (!ln) return '';
    const list = layoutNamesAll();
    let out = '<p>Folders with one of these exact names (any case) are guessed <strong>Layout folder (keep)</strong>. FileCraft keeps their names and uses the folders above them for the words below. Built-in names (Music, Lossless, Albums, Unsorted, …) work too.</p>';
    out += '<div class="fc-album-srcbar"><label for="fc-layout-name-input">Folder name</label><input id="fc-layout-name-input" value="' + esc(ln.input) + '" placeholder="For example Collection or CD Rips" autocomplete="off" spellcheck="false"><button class="btn sm" type="button" data-action="layout-name-add">Add name</button></div>';
    out += '<div class="fc-layout-name-list">';
    if (!list.length) out += '<span class="fc-dim">No names of your own yet.</span>';
    else list.forEach((n) => { out += '<span class="fc-layout-name"><b>' + esc(n) + '</b><button class="btn sm" type="button" data-action="layout-name-remove" data-name="' + esc(n) + '" title="Remove this name from your layout folder names.">Remove</button></span>'; });
    out += '</div><div class="fc-dim">Saved in this browser only. Folders whose level you set by hand keep that level.</div>';
    if (ln.msg) out += '<div class="fc-layout-name-msg">' + esc(ln.msg) + '</div>';
    return out;
  }
  function syncLayoutNamesDialog() {
    const ln = state.layoutNames;
    if (!ln || !state.dialog || state.dialog !== ln.cfg) return;
    const body = $('fc-dialog-body');
    if (body) body.innerHTML = layoutNamesDialogHTML();
  }
  function renderLayoutNames() {
    const ln = state.layoutNames;
    if (!ln) return;
    const cfg = { title: 'Layout folder names', sub: 'Folders with these names are guessed Layout folder (keep) in this browser', html: layoutNamesDialogHTML(), msg: '', buttons: [{ label: 'Close', act: closeLayoutNames }], wide: true };
    ln.cfg = cfg;
    openDialog(cfg);
  }
  function openLayoutNamesDialog(prefill) {
    const from = state.folderLevel ? 'folderLevel' : (state.albumFolder ? 'albumFolder' : '');
    state.layoutNames = { input: String(prefill || '').slice(0, 60), cfg: null, from: from, msg: '' };
    renderLayoutNames();
  }
  function closeLayoutNames() {
    const ln = state.layoutNames;
    state.layoutNames = null;
    if (ln && ln.from === 'folderLevel' && state.folderLevel) {
      const fl = state.folderLevel;
      const entry = state.entries.find((x) => x.id === fl.entryId);
      if (entry && fl.node) { fl.node = findFolderNode(entry.node, fl.node.relPath || '') || fl.node; fl.cfg.html = folderLevelHTML(entry, fl.node); openDialog(fl.cfg); return; }
    } else if (ln && ln.from === 'albumFolder' && state.albumFolder) {
      const ac = state.albumFolder;
      ac.cfg.html = albumFolderHTML();
      openDialog(ac.cfg);
      return;
    }
    closeDialog();
  }
  function layoutNamesChanged() {
    const ac = state.albumFolder;
    if (ac) albumFolderRebuild(ac);
    syncFolderLevelDialog();
    syncAlbumFolderDialog();
    renderSidebar();
    const active = state.entries.find((x) => x.id === state.active);
    if (active && active.type === 'folder') renderMain();
  }
  function layoutNameAddFrom(btn) {
    const A = window.FileCraftAlbums, ln = state.layoutNames;
    if (!A) return;
    const inp = ln ? $('fc-layout-name-input') : null;
    const raw = ln ? String((inp && inp.value) || ln.input || '').trim() : String((btn && btn.dataset && btn.dataset.name) || '').trim();
    const clean = typeof A.cleanLayoutNames === 'function' ? A.cleanLayoutNames([raw]) : [];
    const show = (msg) => { if (ln) { ln.msg = msg; syncLayoutNamesDialog(); } else toast(msg); };
    if (ln) ln.input = raw;
    if (!clean.length) { show('Type a folder name first.'); return; }
    const name = clean[0];
    if (layoutNameBuiltIn(name)) { show('"' + name + '" is a built-in layout folder name. It already works.'); return; }
    const list = layoutNamesAll();
    if (list.some((n) => n.toLowerCase() === name.toLowerCase())) { show('"' + name + '" is already in your layout folder names.'); return; }
    list.push(name);
    const saved = layoutNamesWrite(list);
    if (ln) ln.input = '';
    show('"' + name + '" added. Folders named "' + name + '" are guessed Layout folder (keep). ' + saved.length + ' name' + (saved.length === 1 ? '' : 's') + ' in your list.');
    layoutNamesChanged();
  }
  function layoutNameRemoveFrom(btn) {
    const A = window.FileCraftAlbums, ln = state.layoutNames;
    const name = String((btn && btn.dataset && btn.dataset.name) || '').trim();
    if (!A || !name) return;
    const list = layoutNamesAll();
    const left = list.filter((n) => n.toLowerCase() !== name.toLowerCase());
    const show = (msg) => { if (ln) { ln.msg = msg; syncLayoutNamesDialog(); } else toast(msg); };
    if (left.length === list.length) { show('"' + name + '" is not in your layout folder names.'); return; }
    const saved = layoutNamesWrite(left);
    show('"' + name + '" removed. ' + saved.length + ' name' + (saved.length === 1 ? '' : 's') + ' left in your list.');
    layoutNamesChanged();
  }

  /* ---------- Tag editor: edit tag cells, save tags into the audio files, masks, functions, Actions, AcoustID ---------- */
  const TAG_ACTIONS_KEY = 'fc.tagActions.v1';
  const TE_ALBUM_FIELDS = ['album', 'albumArtist', 'year', 'genre', 'label', 'disc', 'comment'];
  const ACOUSTID_KEY = 'fc.acoustidKey.v1';
  function tagActionsAll() {
    try { const a = JSON.parse(localStorage.getItem(TAG_ACTIONS_KEY) || '[]'); return Array.isArray(a) ? a.filter((x) => x && typeof x.name === 'string' && Array.isArray(x.steps)) : []; } catch (e) { return []; }
  }
  function tagActionsSave(list) { try { localStorage.setItem(TAG_ACTIONS_KEY, JSON.stringify(list.slice(0, 40))); } catch (e) { /* ignore */ } }
  function acoustidKey() { try { return localStorage.getItem(ACOUSTID_KEY) || ''; } catch (e) { return ''; } }
  function acoustidKeySet(v) { const t = String(v == null ? '' : v).trim(); try { if (t) localStorage.setItem(ACOUSTID_KEY, t); else localStorage.removeItem(ACOUSTID_KEY); } catch (e) { /* ignore */ } }
  /* ---------- undo for tag saves and moves: kept in the one Undo history (js/undolog.js) ---------- */
  /* The tag editor's own steps that are not undone yet, oldest first. */
  async function undoRead() {
    const U = window.FileCraftUndo;
    if (!U) return [];
    await U.ready;
    return (await U.list()).filter((e) => !e.undone && e.source === 'tag' && (e.kind === 'save' || e.kind === 'move')).reverse();
  }
  function undoStart(meta, planned) { return window.FileCraftUndo ? window.FileCraftUndo.begin(meta, planned) : null; }
  function undoNote() { return window.FileCraftUndo ? esc(window.FileCraftUndo.note()) : 'There is no undo record in this page.'; }
  /* Undo from a screen that refreshes itself, so the fc-undone refresh below is skipped. */
  let undoInline = 0;
  async function undoHere(id) {
    undoInline++;
    try { return await window.FileCraftUndo.undo(id); }
    finally { undoInline--; }
  }
  /* Read open folders again after an undo made from the Undo history window. */
  async function reloadFolderEntries() {
    for (const entry of state.entries) {
      const top = entry.node;
      if (!top || !top.handle) continue;
      const open = [];
      const note = (n) => { if (n && n.loaded) { open.push(n.relPath || ''); (n.dirs || []).forEach(note); } };
      note(top);
      resetFolderNodeCache(top);
      for (const rel of open) {
        let node = top;
        for (const seg of rel.split('/').filter(Boolean)) node = node && (node.dirs || []).find((d) => d.name === seg);
        if (node) { try { await loadFolderNode(node); } catch (e) { /* shown on the next open */ } }
      }
    }
    renderSidebar();
    renderMain();
  }
  /* Finish a step and return how many tag editor steps can be undone. */
  async function undoPush(run) {
    if (!run) return -1;
    await run.end();
    return (await undoRead()).length;
  }
  const TAG_NAME_PRESETS = [
    { label: 'Album artist / Album / Track - Title', mask: '%albumartist%/%album%/$num(%track%,2) - %title%' },
    { label: 'Lossless or Lossy / Album artist / (Year) - Album / Disc-Track Title', mask: '%quality%/%albumartist%/(%year%) - %album%/%disc%-$num(%track%,2) %title%' },
    { label: 'Music / Lossless or Lossy / Album artist / (Year) - Album / Disc-Track Title', mask: 'Music/%quality%/%albumartist%/(%year%) - %album%/%disc%-$num(%track%,2) %title%' },
    { label: 'Music / Lossless or Lossy / Discographies / Album artist / (Year) Album / Track - Title', mask: 'Music/%quality%/Discographies/%albumartist%/(%year%) %album%/$num(%track%,2) - %title%' },
    { label: 'Music / Lossless or Lossy / Albums / Album artist / (Year) Album / Track - Title', mask: 'Music/%quality%/Albums/%albumartist%/(%year%) %album%/$num(%track%,2) - %title%' },
    { label: 'Music / Lossless or Lossy / Compilations / Album artist / (Year) Album / Track - Title', mask: 'Music/%quality%/Compilations/%albumartist%/(%year%) %album%/$num(%track%,2) - %title%' },
    { label: 'Music / Lossless or Lossy / Soundtracks / Album artist / (Year) Album / Track - Title', mask: 'Music/%quality%/Soundtracks/%albumartist%/(%year%) %album%/$num(%track%,2) - %title%' },
    { label: 'Music / Lossless or Lossy / Various Artists / (Year) Album / Track - Title', mask: 'Music/%quality%/Various Artists/(%year%) %album%/$num(%track%,2) - %title%' },
    { label: 'Music / Lossless or Lossy / Music Labels / Label / (Year) Album / Track - Title', mask: 'Music/%quality%/Music Labels/%label%/(%year%) %album%/$num(%track%,2) - %title%' },
    { label: 'Music / Other / Live Recordings / Album artist / (Year) Album / Track - Title', mask: 'Music/Other/Live Recordings/%albumartist%/(%year%) %album%/$num(%track%,2) - %title%' },
    { label: 'Music / Other / Demos / Album artist / (Year) Album / Track - Title', mask: 'Music/Other/Demos/%albumartist%/(%year%) %album%/$num(%track%,2) - %title%' },
    { label: 'Music / Other / Bootlegs / Album artist / (Year) Album / Track - Title', mask: 'Music/Other/Bootlegs/%albumartist%/(%year%) %album%/$num(%track%,2) - %title%' },
    { label: 'Music / Other / Radio Shows / Album artist / (Year) Album / Track - Title', mask: 'Music/Other/Radio Shows/%albumartist%/(%year%) %album%/$num(%track%,2) - %title%' },
    { label: 'Music / Other / Unsorted / Album artist / (Year) Album / Track - Title', mask: 'Music/Other/Unsorted/%albumartist%/(%year%) %album%/$num(%track%,2) - %title%' },
    { label: 'Artist / (Year) - Album / Track - Title', mask: '%artist%/(%year%) - %album%/$num(%track%,2) - %title%' },
    { label: 'Label / Album / Track - Title', mask: '%label%/%album%/$num(%track%,2) - %title%' },
    { label: 'Discography / Artist / (Year) - Album / Track Title', mask: 'Discography/%albumartist%/(%year%) - %album%/$num(%track%,2) %title%' },
    { label: 'Artist - Album / Track - Title', mask: '%albumartist% - %album%/$num(%track%,2) - %title%' },
    { label: 'Artist / (Year) - Album / Disc folder for disc 2+ / Track - Title', mask: '%artist%/(%year%) - %album%/$ifgt(%disc%,1,Disc %disc%/,)$num(%track%,2) - %title%' },
    { label: 'Album artist / Album / Disc folder for disc 2+ / Track - Title', mask: '%albumartist%/%album%/$ifgt(%disc%,1,Disc %disc%/,)$num(%track%,2) - %title%' },
  ];
  /* Saved naming layouts: name + mask pairs in this browser. The mask sets folders, branch folders and file names
     (a / makes a folder). Use them on other folders and formats to keep the same layout. */
  const TAG_LAYOUTS_KEY = 'fc.tagLayouts.v1';
  function tagLayoutsAll() { try { const raw = localStorage.getItem(TAG_LAYOUTS_KEY); const Tw = window.FileCraftTagWrite; const list = raw ? JSON.parse(raw) : []; return Tw && typeof Tw.cleanLayouts === 'function' ? Tw.cleanLayouts(list) : []; } catch (e) { return []; } }
  function tagLayoutsWrite(list) { const Tw = window.FileCraftTagWrite; const clean = Tw && typeof Tw.cleanLayouts === 'function' ? Tw.cleanLayouts(list) : []; try { localStorage.setItem(TAG_LAYOUTS_KEY, JSON.stringify(clean)); } catch (e) { /* ignore */ } return clean; }
  function tagLayoutOptionsHTML(currentMask, placeholder) {
    let out = '<option value="">' + esc(placeholder || 'Folder templates…') + '</option>' + TAG_NAME_PRESETS.map((p) => '<option value="' + esc(p.mask) + '"' + (currentMask === p.mask ? ' selected' : '') + '>' + esc(p.label) + '</option>').join('');
    const saved = tagLayoutsAll();
    if (saved.length) out += '<optgroup label="My saved layouts">' + saved.map((p) => '<option value="' + esc(p.mask) + '"' + (currentMask === p.mask ? ' selected' : '') + '>Saved: ' + esc(p.name) + '</option>').join('') + '</optgroup>';
    return out;
  }
  function tagEditorTools(te) {
    if (!te.tools) te.tools = { fn: 'replace', field: 'all', arg1: '', arg2: '', cs: false, actionName: '', saved: '', allField: 'album', allVal: '', readMask: '%artist% - %album% - %track% - %title%', nameMask: '%albumartist% - $num(%track%,2) - %title%', layoutName: '', key: acoustidKey() };
    return te.tools;
  }
  function teOrig(it, f) { return String((it.tags && it.tags[f]) || ''); }
  function teVal(it, f) { return it.edits && Object.prototype.hasOwnProperty.call(it.edits, f) ? String(it.edits[f]) : teOrig(it, f); }
  function teIsDirty(it, f) { return teVal(it, f) !== teOrig(it, f); }
  function teDirtyFields(it) { return window.FileCraftTagWrite.FIELDS.filter((f) => teIsDirty(it, f)); }
  function teDirtyRows(te) { return te.files.filter((it) => teDirtyFields(it).length > 0 || !!it.cover); }
  function extOfName(name) { const m = String(name || '').match(/\.([A-Za-z0-9]{1,5})$/); return m ? m[1] : ''; }
  function teMerged(it) {
    const Tw = window.FileCraftTagWrite;
    const out = Object.assign({}, it.tags || {});
    for (const f of Tw.ALL_FIELDS) {
      const v = it.edits && Object.prototype.hasOwnProperty.call(it.edits, f) ? it.edits[f] : out[f];
      const c = Tw.clean(v);
      if (c) out[f] = c; else delete out[f];
    }
    return Tw.cleanAll(out);
  }
  async function openTagEditorDialog(entry, node) {
    const A = window.FileCraftAlbums, Tw = window.FileCraftTagWrite;
    if (!A || !Tw) { toast('The tag editor is not available.'); return; }
    const rootNode = findFolderNode(entry.node, entry.openPath) || entry.node;
    const dirNode = node || rootNode;
    if (!dirNode.loaded) { toast('Reading the folder…'); try { await loadFolderNode(dirNode); } catch (e) { /* shown as a note */ } }
    const list = (dirNode.files || []).filter((f) => f.file && ALBUM_EXTS.test(f.name));
    if (!list.length) { toast('This folder has no audio files to edit.'); return; }
    const files = [];
    for (const rec of list.slice(0, 300)) {
      let tags = rec.tags;
      if (tags === undefined) {
        try { tags = typeof A.readFileTags === 'function' ? await A.readFileTags(rec.file) : A.parseTags(await rec.file.slice(0, 512 * 1024).arrayBuffer()); }
        catch (e) { tags = {}; }
        rec.tags = tags;
      }
      files.push({ name: rec.name, rec: rec, tags: Object.assign({}, tags || {}), edits: {}, busy: false, res: null, error: '', cover: null });
    }
    const cfg = { title: 'Tag editor — "' + dirNode.name + '"', sub: 'Edit a cell, then select Save tags to write the changes into the audio files. Nothing is written to disk until you confirm.', html: '', msg: '', buttons: [{ label: 'Close', act: closeTagEditorDialog }], wide: true };
    const te = { entryId: entry.id, node: dirNode, rootNode: rootNode, files: files, steps: [], message: '', running: false, cfg: cfg, tools: null, toolsOpen: false, cover: null, undo: { count: 0, busy: false }, dups: null, check: null };
    state.tagEditor = te;
    tagEditorTools(te);
    te.tools.saved = (tagActionsAll()[0] && tagActionsAll()[0].name) || '';
    try { te.undo.count = (await undoRead()).length; } catch (e) { te.undo.count = 0; }
    showTagEditor();
  }
  function closeTagEditorDialog() {
    if (state.tagEditor && state.tagEditor.running) return;
    state.tagEditor = null;
    closeDialog();
  }
  function showTagEditor() {
    const te = state.tagEditor;
    if (!te) return;
    openDialog(te.cfg);
    syncTagEditorDialog();
  }
  function syncTagEditorDialog() {
    const te = state.tagEditor;
    if (!te || !state.dialog || state.dialog !== te.cfg) return;
    te.cfg.html = tagEditorHTML(te);
    const body = $('fc-dialog-body');
    if (body) { body.innerHTML = te.cfg.html; hydrateCovers(body); }
  }
  function tagStepText(s) {
    const Tw = window.FileCraftTagWrite;
    const fld = s.field && s.field !== 'all' ? (Tw.FIELD_LABELS[s.field] || s.field) : 'all text fields';
    if (s.fn === 'replace') return 'Replace "' + s.find + '" with "' + (s.with || '') + '" in ' + fld + (s.cs ? ' (match case)' : ' (any case)');
    if (s.fn === 'regex') return 'RegExp /' + s.pattern + '/' + (s.flags || '') + ' → "' + (s.with || '') + '" in ' + fld;
    if (s.fn === 'trim') return 'Trim spaces in ' + fld;
    if (s.fn === 'case') return 'Case ' + s.mode + ' in ' + fld;
    if (s.fn === 'prefix') return 'Add "' + s.text + '" at the start of ' + fld;
    if (s.fn === 'suffix') return 'Add "' + s.text + '" at the end of ' + fld;
    return String(s.fn);
  }
  function tagEditorHTML(te) {
    const Tw = window.FileCraftTagWrite, t = tagEditorTools(te), nDirty = teDirtyRows(te).length;
    let out = '';
    if (!te.node.handle) out += '<p class="fc-fold-note">This folder has no directory handle with edit access. FileCraft can change the cells, but it cannot write the tags into the files or rename them. Drop the folder in FileCraft again and keep Allow when the browser asks for edit access.</p>';
    out += '<div class="fc-album-bar fc-te-bar"><span class="fc-dim" id="fc-te-count">' + te.files.length + ' audio file' + (te.files.length === 1 ? '' : 's') + ' · ' + nDirty + ' with unsaved edits' + (te.running ? ' · working…' : '') + '</span><span class="fc-album-item-act">' +
      '<button class="btn sm" type="button" data-action="te-check"' + (te.running ? ' disabled' : '') + ' title="Check albums (album artist, year, track order, cover), artist name styles and genres">Library check…</button>' +
      '<button class="btn sm" type="button" data-action="te-dups"' + (te.running ? ' disabled' : '') + ' title="Find audio files with the same audio data and move the copies into a Duplicates folder">Find duplicates…</button>' +
      '<button class="btn sm" type="button" data-action="te-release"' + (te.running ? ' disabled' : '') + ' title="Fill title, artist, album, track, year, label, record number, genre, MusicBrainz IDs and sort names for all rows from one MusicBrainz release">Fill from MusicBrainz…</button>' +
      '<button class="btn sm" type="button" data-action="te-scan"' + (te.running ? ' disabled' : '') + ' title="Fingerprint every audio file and fill the cells from the best AcoustID match">Scan folder with AcoustID…</button>' +
      '<button class="btn sm" type="button" data-action="te-bpm-all"' + (te.running ? ' disabled' : '') + ' title="Measure the tempo (BPM) of every row that has no BPM, in the browser. It fills the BPM cells; nothing is saved until you select Save tags">Analyze BPM…</button>' +
      '<button class="btn sm" type="button" data-action="te-undo"' + (te.running || te.undo.busy || !te.undo.count ? ' disabled' : '') + ' title="Undo the last tag save or move in this browser (works after a reload)">Undo last (' + te.undo.count + ')</button>' +
      '<button class="btn sm primary" type="button" data-action="te-save"' + (te.running || !nDirty ? ' disabled' : '') + '>Save tags…</button></span></div>';
    if (te.cover) out += tagCoverPanelHTML(te);
    if (te.message) out += '<div class="fc-fold-note" id="fc-te-msg">' + esc(te.message) + '</div>';
    const tAllField = TE_ALBUM_FIELDS.indexOf(t.allField) >= 0 ? t.allField : 'album';
    out += '<div class="fc-album-bar fc-te-albumacts" id="fc-te-albumacts"><b class="fc-dim">Album edit actions</b>' +
      '<label for="fc-te-all-field">Field</label><select id="fc-te-all-field" aria-label="Field for all rows">' + TE_ALBUM_FIELDS.map((f) => '<option value="' + f + '"' + (tAllField === f ? ' selected' : '') + '>' + Tw.FIELD_LABELS[f] + '</option>').join('') + '</select>' +
      '<input id="fc-te-all-val" value="' + esc(t.allVal || '') + '" placeholder="Value for every row (empty clears)" autocomplete="off" spellcheck="false" aria-label="Value for every row">' +
      '<button class="btn sm" type="button" data-action="te-all-set"' + (te.running ? ' disabled' : '') + ' title="Put this value in the cell for every row. The cells are unsaved edits until Save tags">Set all rows</button>' +
      '<button class="btn sm" type="button" data-action="te-all-number"' + (te.running ? ' disabled' : '') + ' title="Number Track 01, 02, ... in row order; a track total stays">Number tracks</button>' +
      '<button class="btn sm" type="button" data-action="te-all-fill"' + (te.running ? ' disabled' : '') + ' title="Copy album, album artist, year, genre and label from row 1 into empty cells">Fill empty from row 1</button></div>';
    out += '<details class="fc-te-tools" id="fc-te-tools"' + (te.toolsOpen ? ' open' : '') + '><summary>Masks, functions and Actions, AcoustID</summary>';
    out += '<div class="fc-te-group"><h4>Masks</h4>' +
      '<div class="fc-album-srcbar"><label for="fc-te-readmask">Tags from names</label><input id="fc-te-readmask" value="' + esc(t.readMask) + '" placeholder="%artist% - %album% - %track% - %title%" autocomplete="off" spellcheck="false"><button class="btn sm" type="button" data-action="te-mask-read">Fill cells from names</button><span class="fc-dim">Tokens: %artist% %albumartist% %album% %track% %disc% %year% %title% %genre% %label% %catno% %comment% %composer% %bpm% %musicbrainz_trackid% %musicbrainz_albumid% %titlesort% %artistsort% %albumartistsort% %albumsort%</span></div>' +
      '<div class="fc-album-srcbar"><label for="fc-te-namemask">Names from tags</label><input id="fc-te-namemask" value="' + esc(t.nameMask) + '" placeholder="%albumartist% - $num(%track%,2) - %title%" autocomplete="off" spellcheck="false"><select id="fc-te-preset" aria-label="Folder templates">' + tagLayoutOptionsHTML(t.nameMask) + '</select><button class="btn sm" type="button" data-action="te-mask-names">Rename files from tags…</button></div><div class="fc-dim fc-te-hint">A / in the mask makes folders: each part is a folder name and the last part is the file name. $num(%track%,2) adds a leading zero. %quality% is Lossless or Lossy (from the file type), %format% is the file type in capitals. The new name uses the tag cells as they are now, also unsaved edits. Functions: $if2(a,b,…) takes the first non-empty value, for example $if2(%year%,Unknown Year); $if(cond,then,else) and $ifnot(cond,then,else) choose by a value; $ifgt(a,b,then,else) and $ifeq(a,b,then,else) compare two values, for example $ifgt(%disc%,1,Disc %disc%/,) makes a Disc folder only for disc 2 and up. Commas separate the parts. Names are made safe for disk: a-z, 0-9, spaces and safe special characters ( - _ ( ) &amp; , ! ); bad characters become -.</div>' + '<div class="fc-album-srcbar fc-te-layoutbar"><label for="fc-te-layout-name">Save layout</label><input id="fc-te-layout-name" value="' + esc(t.layoutName || '') + '" placeholder="Layout name (for example My music tree)" autocomplete="off" spellcheck="false"><button class="btn sm" type="button" data-action="te-layout-save" title="Save the current Names from tags mask as a layout in this browser">Save layout</button><button class="btn sm" type="button" data-action="te-layout-del" title="Delete the named saved layout">Delete layout</button><span class="fc-dim">Saved in this browser only. Use a saved layout on other folders and formats to keep one layout. Saved layouts are in Folder templates under My saved layouts.</span></div></div>';
    const fnOpts = [['replace', 'Replace text'], ['regex', 'Replace with RegExp'], ['trim', 'Trim spaces'], ['case-upper', 'Case to UPPER'], ['case-lower', 'Case to lower'], ['case-title', 'Case to Title'], ['case-sentence', 'Case to Sentence'], ['prefix', 'Add text at the start'], ['suffix', 'Add text at the end']];
    out += '<div class="fc-te-group"><h4>Functions and Actions</h4>' +
      '<div class="fc-album-srcbar"><label for="fc-te-fn">Function</label><select id="fc-te-fn">' + fnOpts.map((o) => '<option value="' + o[0] + '"' + (t.fn === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>' +
      '<label for="fc-te-field">Field</label><select id="fc-te-field"><option value="all"' + (t.field === 'all' ? ' selected' : '') + '>All text fields</option>' + Tw.FIELDS.map((f) => '<option value="' + f + '"' + (t.field === f ? ' selected' : '') + '>' + Tw.FIELD_LABELS[f] + '</option>').join('') + '</select>' +
      '<input id="fc-te-arg1" value="' + esc(t.arg1) + '" placeholder="Text to find, pattern, or text" autocomplete="off" spellcheck="false">' +
      '<input id="fc-te-arg2" value="' + esc(t.arg2) + '" placeholder="Replace with" autocomplete="off" spellcheck="false">' +
      '<label class="fc-te-check"><input type="checkbox" id="fc-te-cs"' + (t.cs ? ' checked' : '') + '> Match case</label>' +
      '<button class="btn sm" type="button" data-action="te-fn-add">Add step</button>' +
      '<button class="btn sm" type="button" data-action="te-fn-apply"' + (!te.steps.length || te.running ? ' disabled' : '') + '>Apply steps to cells</button></div>';
    if (te.steps.length) {
      out += '<ol class="fc-te-steps">';
      te.steps.forEach((s, i) => { out += '<li>' + esc(tagStepText(s)) + ' <button class="btn sm" type="button" data-action="te-step-del" data-index="' + i + '" title="Remove this step">✕</button></li>'; });
      out += '</ol>';
    } else out += '<div class="fc-dim">No steps yet. Add one or more steps; Apply runs them in order on the cells. Empty cells are not changed.</div>';
    const acts = tagActionsAll();
    out += '<div class="fc-album-srcbar"><label for="fc-te-saved">Saved Actions</label><select id="fc-te-saved"><option value="">Pick a saved Action…</option>' + acts.map((a) => '<option value="' + esc(a.name) + '"' + (t.saved === a.name ? ' selected' : '') + '>' + esc(a.name) + ' (' + a.steps.length + ' step' + (a.steps.length === 1 ? '' : 's') + ')</option>').join('') + '</select>' +
      '<button class="btn sm" type="button" data-action="te-action-load">Load</button><button class="btn sm" type="button" data-action="te-action-del">Delete</button>' +
      '<input id="fc-te-action-name" value="' + esc(t.actionName) + '" placeholder="Action name" autocomplete="off"><button class="btn sm" type="button" data-action="te-action-save">Save Action</button><span class="fc-dim">Saved in this browser only.</span></div></div>';
    out += '<div class="fc-te-group"><h4>AcoustID</h4>' +
      '<div class="fc-album-srcbar"><label for="fc-acoustid-key">AcoustID key</label><input id="fc-acoustid-key" type="password" value="' + esc(t.key || acoustidKey()) + '" placeholder="Paste your AcoustID application key" autocomplete="off" spellcheck="false"><button class="btn sm" type="button" data-action="te-acoustid-save">Save key</button><span class="fc-dim">Free key: acoustid.org/new-application. The audio stays in this browser: FileCraft decodes it, makes a Chromaprint fingerprint with a WebAssembly module from the jsDelivr CDN (MIT, about 120 KB, first use only), and sends only the fingerprint, the length and your key to AcoustID. Then select <strong>AcoustID</strong> on a row, or select <strong>Scan folder with AcoustID…</strong> above the table to scan every row.</span></div></div>';
    out += '</details>';
    out += '<div class="fc-tagscroll fc-tescroll"><table class="fc-tagtable fc-tetable"><thead><tr><th>File</th><th>Cover</th>' + Tw.FIELDS.map((f) => '<th>' + Tw.FIELD_LABELS[f] + '</th>').join('') + '<th>Match</th></tr></thead><tbody>';
    te.files.forEach((it, i) => {
      const covLabel = it.cover ? (it.cover.mode === 'remove' ? 'Remove cover*' : 'New cover*') : 'Cover…';
      out += '<tr><td class="fc-tagfile">' + esc(it.name) + '</td><td>' + (it.rec && it.rec.file ? coverSlotHTML(() => coverUrlForRec(it.rec), 'fc-cov-row') : '') + '<button class="btn sm' + (it.cover ? ' fc-te-covdirty' : '') + '" type="button" data-action="te-cover" data-index="' + i + '"' + (te.running ? ' disabled' : '') + ' title="Look at the cover image of this file, set a cover from a file or from the web, or remove it">' + esc(covLabel) + '</button></td>';
      Tw.FIELDS.forEach((f) => {
        out += '<td><input class="fc-te-cell' + (teIsDirty(it, f) ? ' fc-te-dirty' : '') + '" data-te-i="' + i + '" data-te-f="' + f + '" value="' + esc(teVal(it, f)) + '" autocomplete="off" spellcheck="false"' + (te.running ? ' disabled' : '') + ' aria-label="' + esc(Tw.FIELD_LABELS[f] + ' for ' + it.name) + '"></td>';
      });
      out += '<td>' + (it.busy ? '<span class="fc-dim">' + esc(it.busyText || 'Listening…') + '</span>' : '<button class="btn sm" type="button" data-action="te-acoustid" data-index="' + i + '"' + (te.running ? ' disabled' : '') + ' title="Make a fingerprint of this file in the browser and look it up on AcoustID">AcoustID</button> <button class="btn sm" type="button" data-action="te-bpm" data-index="' + i + '"' + (te.running ? ' disabled' : '') + ' title="Measure the tempo (BPM) of this file in the browser. It fills the BPM cell; nothing is saved until you select Save tags">BPM</button>') + '</td></tr>';
    });
    out += '</tbody></table></div>';
    const withRes = te.files.map((it, i) => ({ it: it, i: i })).filter((x) => x.it.res || x.it.error);
    if (withRes.length) {
      out += '<div class="fc-te-group"><h4>AcoustID results</h4>';
      for (const x of withRes) {
        const it = x.it;
        if (it.error) { out += '<div class="fc-rename-err">✗ ' + esc(it.name) + ': ' + esc(it.error) + '</div>'; continue; }
        if (!it.res || !it.res.cands || !it.res.cands.length) { out += '<div class="fc-dim">' + esc(it.name) + ': AcoustID found no match' + (it.res && it.res.note ? ' (' + esc(it.res.note) + ')' : '') + '.</div>'; continue; }
        out += '<div class="fc-te-res"><b>' + esc(it.name) + '</b>';
        it.res.cands.forEach((c, j) => {
          out += '<div class="fc-album-srcbar"><span class="fc-dim">' + Math.round((c.score || 0) * 100) + '%</span><span><strong>' + esc(c.title || '?') + '</strong> · ' + esc(c.artist || '?') + (c.album ? ' · ' + esc(c.album) : '') + (c.year ? ' (' + esc(c.year) + ')' : '') + '</span><button class="btn sm" type="button" data-action="te-acoustid-use" data-index="' + x.i + '" data-cand="' + j + '">Use these tags</button></div>';
        });
        out += '</div>';
      }
      out += '</div>';
    }
    return out;
  }
  /* ---------- cover art panel: look at the cover, set it from a file or the web, remove it; Save tags writes it ---------- */
  function teCoverRevoke(c) {
    if (!c) return;
    for (const k of ['origUrl', 'pendingUrl']) { if (c[k]) { try { URL.revokeObjectURL(c[k]); } catch (e) { /* ignore */ } c[k] = ''; } }
  }
  function tagCoverPanelHTML(te) {
    const c = te.cover, it = c && te.files[c.index];
    if (!c || !it) return '';
    const dis = c.busy ? ' disabled' : '';
    let out = '<div class="fc-te-cover" id="fc-te-coverpanel"><div class="fc-album-srcbar"><strong>Cover — ' + esc(it.name) + '</strong>' +
      '<button class="btn sm" type="button" data-action="te-cover-pick"' + dis + '>Choose image file…</button>' +
      '<button class="btn sm" type="button" data-action="te-cover-web"' + dis + '>Find cover on the web</button>' +
      '<button class="btn sm" type="button" data-action="te-cover-amazon"' + dis + ' title="Paste an Amazon link, an ASIN or an Amazon image link to use its cover">Amazon link…</button>' +
      '<button class="btn sm" type="button" data-action="te-cover-remove"' + dis + '>Remove cover</button>' +
      (it.cover ? '<button class="btn sm" type="button" data-action="te-cover-revert"' + dis + '>Keep the old cover</button>' : '') +
      '<button class="btn sm" type="button" data-action="te-cover-close"' + dis + '>Close</button></div>';
    out += '<input type="file" id="fc-te-cover-file" accept="image/jpeg,image/png,image/gif,image/*" hidden>';
    if (c.amazonOpen) out += '<div class="fc-album-srcbar"><label for="fc-te-amazon-cover">Amazon link</label><input id="fc-te-amazon-cover" value="' + esc(c.amazonQ || '') + '" placeholder="Paste an Amazon album link, ASIN or Amazon image link" autocomplete="off" spellcheck="false"><button class="btn sm" type="button" data-action="te-cover-amazon-get"' + dis + '>Get cover</button><span class="fc-dim">Open the album on Amazon and copy its link, or right-click the cover image and choose Copy image address. FileCraft uses the ASIN to find a MusicBrainz release cover, or loads an Amazon image link directly.</span></div>';
    out += '<div class="fc-te-covrow"><div class="fc-te-covbox"><div class="fc-dim">Now on disk</div>' + (c.busy ? '<div class="fc-dim">Reading the cover…</div>' : (c.orig && c.origUrl ? '<img class="fc-te-preview" src="' + c.origUrl + '" alt="Cover in the file">' : '<div class="fc-dim">No cover in this file.</div>')) + '</div>';
    out += '<div class="fc-te-covbox"><div class="fc-dim">After Save tags</div>' + (c.pending ? (c.pending.mode === 'remove' ? '<div class="fc-dim">The cover will be removed.</div>' : (c.pendingUrl ? '<img class="fc-te-preview" src="' + c.pendingUrl + '" alt="New cover">' : '')) : '<div class="fc-dim">No change.</div>') + '</div></div>';
    if (c.orig && !c.busy) out += '<div class="fc-dim">On disk: ' + c.orig.width + '×' + c.orig.height + ' ' + esc(c.orig.mime || '') + ', ' + Math.max(1, Math.round(c.orig.bytes.length / 1024)) + ' KB.</div>';
    if (c.pending) out += '<div class="fc-te-covnote">' + esc(c.pending.mode === 'remove' ? 'The cover will be removed when you select Save tags.' : 'New cover: ' + c.pending.text + '. Select Save tags to write it into the file.') + '</div>';
    if (c.note) out += '<div class="fc-dim">' + esc(c.note) + '</div>';
    if (c.error) out += '<div class="fc-rename-err">' + esc(c.error) + '</div>';
    out += '</div>';
    return out;
  }
  function teCoverSetPending(te, pending) {
    const c = te.cover, it = c && te.files[c.index];
    if (!c || !it) return;
    if (c.pendingUrl) { try { URL.revokeObjectURL(c.pendingUrl); } catch (e) { /* ignore */ } c.pendingUrl = ''; }
    c.pending = pending; c.note = ''; c.error = '';
    if (pending && pending.mode === 'set') {
      it.cover = { mode: 'set', bytes: pending.bytes, mime: pending.mime, text: pending.text };
      c.pendingUrl = URL.createObjectURL(new Blob([pending.bytes], { type: pending.mime || 'image/jpeg' }));
    } else if (pending && pending.mode === 'remove') it.cover = { mode: 'remove', text: 'Remove cover' };
    else it.cover = null;
    syncTagEditorDialog();
  }
  async function tagCoverOpen(index) {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor, it = te && te.files[index];
    if (!Tw || !te || !it || te.running) return;
    if (te.cover) teCoverRevoke(te.cover);
    te.cover = { index: index, busy: true, orig: null, origUrl: '', pending: null, pendingUrl: '', note: '', error: '' };
    syncTagEditorDialog();
    const c = te.cover;
    try {
      if (!it.rec || !it.rec.file || typeof it.rec.file.arrayBuffer !== 'function') throw new Error('This file cannot be read in this browser.');
      const buf = new Uint8Array(await it.rec.file.arrayBuffer());
      const r = Tw.readCover(buf);
      if (state.tagEditor !== te || te.cover !== c) return;
      if (!r.ok) throw new Error(r.error || 'The cover of this file cannot be read.');
      c.orig = r.cover || null;
      if (c.orig) c.origUrl = URL.createObjectURL(new Blob([c.orig.bytes], { type: c.orig.mime || 'image/jpeg' }));
      if (it.cover) {
        c.pending = it.cover.mode === 'remove' ? { mode: 'remove' } : { mode: 'set', bytes: it.cover.bytes, mime: it.cover.mime, text: it.cover.text };
        if (c.pending.mode === 'set') c.pendingUrl = URL.createObjectURL(new Blob([it.cover.bytes], { type: it.cover.mime || 'image/jpeg' }));
      }
    } catch (e) { c.error = (e && e.message) || String(e); }
    c.busy = false;
    if (state.tagEditor === te && te.cover === c) syncTagEditorDialog();
  }
  function tagCoverClose() {
    const te = state.tagEditor;
    if (!te || !te.cover || te.cover.busy) return;
    teCoverRevoke(te.cover);
    te.cover = null;
    syncTagEditorDialog();
  }
  function tagCoverRevert() {
    const te = state.tagEditor;
    if (!te || !te.cover || te.cover.busy) return;
    teCoverSetPending(te, null);
  }
  async function tagCoverFile(file) {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor, c = te && te.cover;
    if (!Tw || !te || !c || !file) return;
    if (file.size > 8 * 1024 * 1024) { c.error = 'This image is larger than 8 MB. Use a smaller cover image.'; syncTagEditorDialog(); return; }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const info = Tw.imageInfo(bytes, /^image\//.test(file.type || '') ? file.type : '');
      if (!/^image\/(?:jpeg|png|gif)$/.test(info.mime)) throw new Error('Pick a JPEG, PNG or GIF image.');
      teCoverSetPending(te, { mode: 'set', bytes: bytes, mime: info.mime, text: (file.name || 'image') + ' (' + info.width + '×' + info.height + ')' });
    } catch (e) { c.error = (e && e.message) || String(e); syncTagEditorDialog(); }
  }
  /* Download one cover image (Amazon image link or a cover URL) and check it with Tw.imageInfo. Amazon sends a
     1×1 pixel GIF placeholder for missing images; that is refused with a note. */
  async function amazonImageBytes(Tw, url) {
    let resp = null;
    try { resp = await fetch(url, { mode: 'cors', headers: { Accept: 'image/*' } }); }
    catch (e) { return { ok: false, error: 'Could not download the image: ' + ((e && e.message) || String(e)) } }
    if (!resp.ok) return { ok: false, error: 'The image link answered with HTTP ' + resp.status + '.' };
    const ct = String((resp.headers && resp.headers.get && resp.headers.get('content-type')) || '').toLowerCase();
    let buf = null;
    try { buf = new Uint8Array(await resp.arrayBuffer()); } catch (e) { return { ok: false, error: 'Could not read the image download.' }; }
    if (!buf || !buf.length) return { ok: false, error: 'The image link gave an empty file.' };
    if (buf.length > 8 * 1024 * 1024) return { ok: false, error: 'The image is larger than 8 MB. Use a smaller cover image.' };
    const info = Tw.imageInfo(buf, /^image\//.test(ct) ? ct.split(';')[0].trim() : '');
    if (!/^image\/(?:jpeg|png|gif)$/.test(info.mime)) return { ok: false, error: 'The link did not give a JPEG, PNG or GIF image.' };
    if (info.width < 16 || info.height < 16) return { ok: false, error: 'The link gave a ' + info.width + '×' + info.height + ' pixel placeholder, not a cover. On the Amazon page, right-click the cover image, choose Copy image address, and paste that link instead.' };
    return { ok: true, bytes: buf, mime: info.mime, width: info.width, height: info.height, text: 'Amazon image (' + info.width + '×' + info.height + ')' };
  }
  async function tagCoverAmazon() {
    const A = window.FileCraftAlbums, Tw = window.FileCraftTagWrite, te = state.tagEditor, c = te && te.cover;
    if (!A || !Tw || !te || !c || c.busy) return;
    const p = A.parseAmazon(c.amazonQ || '');
    c.error = ''; c.note = '';
    if (!p) { c.error = 'That is not an Amazon link or ASIN. Open the album on Amazon, copy the link in the address bar and paste it here.'; syncTagEditorDialog(); return; }
    if (p.kind === 'image') {
      c.busy = true; c.note = 'Loading the Amazon image…'; syncTagEditorDialog();
      const r = await amazonImageBytes(Tw, p.imageUrl);
      if (state.tagEditor !== te || te.cover !== c) return;
      c.busy = false; c.note = '';
      if (!r.ok) { c.error = r.error; syncTagEditorDialog(); return; }
      teCoverSetPending(te, { mode: 'set', bytes: r.bytes, mime: r.mime, text: r.text });
      return;
    }
    if (!p.asin) { c.error = 'The link has no Amazon ASIN. Open one album page on Amazon (the address has /dp/ or /albums/ and an ASIN) and copy that link.'; syncTagEditorDialog(); return; }
    c.busy = true; c.note = 'Looking up Amazon ASIN ' + p.asin + ' on MusicBrainz…'; syncTagEditorDialog();
    let res = null, lastNote = '';
    try { res = await A.lookup({ asin: p.asin }, { limit: 3, source: 'musicbrainz', onRetry: (info) => { if (state.tagEditor !== te || te.cover !== c) return; c.note = retryText(info); syncTagEditorDialog(); } }); } catch (e) { lastNote = (e && e.message) || String(e); }
    const cands = ((res && res.candidates) || []).filter((x) => x.source === 'MusicBrainz' && A.coverUrl(x, 500));
    if (!cands.length && res && res.note) lastNote = lastNote || res.note;
    if (!cands.length) {
      if (state.tagEditor !== te || te.cover !== c) return;
      c.busy = false; c.note = '';
      if (/busy/i.test(lastNote)) c.error = lastNote + ' You can also open the album on Amazon, right-click the cover image, choose Copy image address, and paste that image link here.';
      else c.error = 'No MusicBrainz release has Amazon ASIN ' + p.asin + (lastNote ? ' (' + lastNote + ')' : '') + '. On the Amazon page, right-click the cover image, choose Copy image address, and paste that image link here instead.';
      syncTagEditorDialog(); return;
    }
    let found = null;
    for (const cand of cands) {
      const r = await amazonImageBytes(Tw, A.webCoverUrl(cand, 500));
      if (r.ok) { found = { r: r, cand: cand }; break; }
      lastNote = r.error;
    }
    if (state.tagEditor !== te || te.cover !== c) return;
    c.busy = false; c.note = '';
    if (!found) { c.error = 'MusicBrainz has a release for Amazon ASIN ' + p.asin + ', but the cover image did not load. ' + (lastNote || ''); syncTagEditorDialog(); return; }
    teCoverSetPending(te, { mode: 'set', bytes: found.r.bytes, mime: found.r.mime, text: 'MusicBrainz cover for Amazon ASIN ' + p.asin + ' — ' + [found.cand.artist, found.cand.title, found.cand.year].filter(Boolean).join(' · ') + ' (' + found.r.width + '×' + found.r.height + ')' });
  }
  function tagCoverRemove() {
    const te = state.tagEditor, c = te && te.cover;
    if (!te || !c || c.busy) return;
    if (!c.orig) { teCoverSetPending(te, null); c.note = 'This file has no cover on disk. Nothing will be removed.'; syncTagEditorDialog(); return; }
    teCoverSetPending(te, { mode: 'remove' });
  }
  async function tagCoverWeb() {
    const A = window.FileCraftAlbums, Tw = window.FileCraftTagWrite, te = state.tagEditor, c = te && te.cover;
    if (!A || !Tw || !te || !c || c.busy) return;
    const it = te.files[c.index];
    if (!it) return;
    const tags = teMerged(it);
    const artist = String(tags.albumArtist || tags.artist || '').trim();
    const album = String(tags.album || '').trim();
    const title = String(tags.title || '').trim();
    const q = {};
    if (artist && album) { q.artist = artist; q.album = album; }
    else if (album) q.album = album;
    else if (artist) { q.artist = artist; q.title = title; }
    else if (title) q.title = title;
    if (!q.artist && !q.album && !q.title) { c.error = 'Add an album, artist or title to this row first. Then select Find cover on the web again.'; syncTagEditorDialog(); return; }
    c.busy = true; c.error = ''; c.note = 'Looking for a cover on the web…'; syncTagEditorDialog();
    const looks = [Object.assign({}, q), Object.assign({}, q, { source: 'itunes' })];
    if (albumDiscogsToken()) looks.push(Object.assign({}, q, { source: 'discogs' }));
    let found = null, tried = 0, lastNote = '';
    try {
      for (const lq of looks) {
        if (found) break;
        if (lq.source === 'itunes' && !album && !artist && !title) break;
        let res = null;
        try { res = await A.lookup(lq, { limit: 5, source: lq.source, discogsToken: albumDiscogsToken(), onRetry: (info) => { if (state.tagEditor !== te || te.cover !== c) return; c.note = retryText(info); syncTagEditorDialog(); } }); } catch (e) { lastNote = (e && e.message) || String(e); continue; }
        const cands = (res && res.candidates) || [];
        for (const cand of cands) {
          const url = A.webCoverUrl(cand, 500);
          if (!url) continue;
          tried++;
          try {
            const rr = await fetch(url, { mode: 'cors' });
            if (!rr.ok) continue;
            const ct = String(rr.headers.get('content-type') || '').toLowerCase();
            const buf = new Uint8Array(await rr.arrayBuffer());
            if (!buf.length || buf.length > 8 * 1024 * 1024) continue;
            const info = Tw.imageInfo(buf, /^image\//.test(ct) ? ct.split(';')[0].trim() : '');
            if (!/^image\/(?:jpeg|png|gif)$/.test(info.mime)) continue;
            found = { bytes: buf, mime: info.mime, text: (cand.source || 'Web') + ' — ' + [cand.artist, cand.title, cand.year].filter(Boolean).join(' · ') + ' (' + info.width + '×' + info.height + ')' };
            break;
          } catch (e) { lastNote = (e && e.message) || String(e); }
        }
        if (!found && res && res.note && !lastNote) lastNote = res.note;
      }
    } catch (e) { lastNote = (e && e.message) || String(e); }
    if (state.tagEditor !== te || te.cover !== c) return;
    c.busy = false;
    if (found) teCoverSetPending(te, { mode: 'set', bytes: found.bytes, mime: found.mime, text: found.text });
    else {
      c.note = '';
      c.error = 'No cover image was found on the web for "' + [artist, album || title].filter(Boolean).join(' — ') + '"' + (tried ? ' (' + tried + ' cover link' + (tried === 1 ? '' : 's') + ' did not give an image)' : '') + '.' + (lastNote ? ' ' + lastNote : '');
      syncTagEditorDialog();
    }
  }
  /* Album edit actions: bulk edits for one field in every row, track numbers and empty album tags from row 1.
     They change the cells only (unsaved edits). Save tags writes them to the files. */
  function teAlbumSetAll() {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor;
    if (!te || !Tw) return;
    const t = tagEditorTools(te);
    const f = TE_ALBUM_FIELDS.indexOf(t.allField) >= 0 ? t.allField : 'album';
    let val = Tw.clean(t.allVal);
    if (val && f === 'disc') {
      const d = Tw.formatDisc(val);
      if (!d) { te.message = 'Disc must be a number like 2 or 2/3 (number/total). The cells are not changed.'; syncTagEditorDialog(); return; }
      val = d;
    }
    let n = 0;
    te.files.forEach((it) => {
      it.edits[f] = val;
      if (teIsDirty(it, f)) n++;
    });
    te.message = n
      ? 'Set ' + Tw.FIELD_LABELS[f] + ' to ' + (val ? '"' + val + '"' : 'empty') + ' in ' + n + ' row' + (n === 1 ? '' : 's') + '. Nothing is saved yet: select Save tags to write the files.'
      : 'No cell changed: ' + Tw.FIELD_LABELS[f] + ' already has ' + (val ? '"' + val + '"' : 'no value') + ' in every row.';
    syncTagEditorDialog();
  }
  function teAlbumFillFromFirst() {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor;
    if (!te || !Tw || !te.files.length) return;
    const first = teMerged(te.files[0]);
    const fields = ['album', 'albumArtist', 'year', 'genre', 'label'];
    let cells = 0;
    te.files.forEach((it, i) => {
      if (i === 0) return;
      const cur = teMerged(it);
      for (const f of fields) {
        if (cur[f] || !first[f]) continue;
        it.edits[f] = first[f];
        cells++;
      }
    });
    te.message = cells
      ? 'Filled ' + cells + ' empty cell' + (cells === 1 ? '' : 's') + ' from row 1 ("' + te.files[0].name + '"). Nothing is saved yet: select Save tags to write the files.'
      : 'No empty album, album artist, year, genre or label cell to fill from row 1.';
    syncTagEditorDialog();
  }
  function teAlbumNumberTracks() {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor;
    if (!te || !Tw || !te.files.length) return;
    let n = 0;
    te.files.forEach((it, i) => {
      const cur = Tw.splitNumTotal(teVal(it, 'track'));
      const total = cur && cur.total ? cur.total : 0;
      it.edits.track = Tw.formatTrack(String(i + 1) + (total ? '/' + total : ''));
      if (teIsDirty(it, 'track')) n++;
    });
    const last = Tw.formatTrack(String(te.files.length));
    te.message = 'Numbered Track 01 to ' + last + ' in row order (' + n + ' row' + (n === 1 ? '' : 's') + ' changed). Nothing is saved yet: select Save tags to write the files.';
    syncTagEditorDialog();
  }
  function tagEditorMaskRead() {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor;
    if (!te || !Tw) return;
    const mask = String(tagEditorTools(te).readMask || '').trim();
    te.toolsOpen = true;
    if (!mask) { te.message = 'Type a mask for the file names first, for example %artist% - %title%.'; syncTagEditorDialog(); return; }
    let filled = 0, missed = 0, fields = 0;
    te.files.forEach((it) => {
      const got = Tw.tagsFromMask(mask, it.name);
      if (!got) { missed++; return; }
      filled++;
      for (const k of Object.keys(got)) { it.edits[k] = got[k]; fields++; }
    });
    te.message = filled ? 'Filled cells in ' + filled + ' file' + (filled === 1 ? '' : 's') + ' (' + fields + ' value' + (fields === 1 ? '' : 's') + ') from the mask' + (missed ? '. ' + missed + ' name' + (missed === 1 ? '' : 's') + ' did not match the mask.' : '.') + ' Select Save tags to write them.' : 'No file name matches the mask. Check the mask and the file names.';
    syncTagEditorDialog();
  }
  function tagEditorMaskNames() {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor;
    if (!te || !Tw) return;
    const mask = String(tagEditorTools(te).nameMask || '').trim();
    te.toolsOpen = true;
    if (!mask) { te.message = 'Type a mask for the new names first, for example %albumartist% - $num(%track%,2) - %title%.'; syncTagEditorDialog(); return; }
    const rows = [], skipped = [];
    te.files.forEach((it, i) => {
      const ext = (it.name.match(/\.[A-Za-z0-9]{1,5}$/) || [''])[0];
      const nn = Tw.namesFromMask(mask, teMerged(it), ext);
      if (nn && nn !== it.name) rows.push({ oldName: it.name, newName: nn, kind: 'file', on: true, index: i });
      else if (!nn) skipped.push(it.name);
    });
    if (!rows.length) { te.message = 'No file name would change with this mask. Check that the tag cells have the values named in the mask.'; syncTagEditorDialog(); return; }
    te.renames = { rows: rows, skipped: skipped, mask: mask, step: 'confirm', result: null, cfg: null };
    renderTagRename();
  }
  function renderTagRename() {
    const te = state.tagEditor, r = te && te.renames;
    if (!r) return;
    let html = '', buttons = [];
    if (r.step === 'confirm') {
      const hasFolders = r.rows.some((x) => x.newName.indexOf('/') >= 0);
      html = '<p><strong>Rename or move ' + r.rows.length + ' file' + (r.rows.length === 1 ? '' : 's') + ' on disk in "' + esc(te.node.name) + '"?</strong></p><p class="fc-dim">New names come from the tag cells with the mask <code>' + esc(r.mask) + '</code>.' + (hasFolders ? ' A / in the mask makes folders: FileCraft makes the folders and moves the files into them.' : '') + ' FileCraft renames the files on your disk. ' + undoNote() + ' Unsaved tag edits are not written into the files.</p><ul class="fc-rename-confirm">';
      const seen = {};
      r.rows.forEach((x) => {
        const key = x.newName.toLowerCase();
        html += '<li>' + esc(x.oldName) + ' → <strong>' + esc(x.newName) + '</strong>' + (seen[key] ? ' <span class="fc-pill dim">same name as another file: stays as it is</span>' : '') + '</li>';
        seen[key] = true;
      });
      html += '</ul>';
      const skip = r.skipped || [];
      if (skip.length) html += '<p class="fc-dim">Left as they are, because the tags give no file name: ' + skip.map(esc).join(', ') + '.</p>';
      buttons = [{ label: 'Back to tag editor', act: closeTagRename }, { label: 'Yes, rename ' + r.rows.length + ' file' + (r.rows.length === 1 ? '' : 's'), primary: true, act: runTagRename }];
    } else if (r.step === 'busy') { html = '<p>Renaming ' + r.rows.length + ' file' + (r.rows.length === 1 ? '' : 's') + ' on disk…</p>'; buttons = [{ label: 'Renaming…' }]; }
    else {
      const res = r.result || { done: [], errors: [] };
      html = '<p><strong>' + res.done.length + ' renamed</strong>' + (res.errors.length ? ', ' + res.errors.length + ' not renamed.' : '.') + '</p>';
      if (res.done.length) { html += '<ul class="fc-rename-done">'; res.done.forEach((x) => { html += '<li>✓ ' + esc(x.oldName) + ' → <strong>' + esc(x.newName) + '</strong></li>'; }); html += '</ul>'; }
      if (res.errors.length) { html += '<ul class="fc-rename-err">'; res.errors.forEach((x) => { html += '<li>✗ ' + esc(x) + '</li>'; }); html += '</ul>'; }
      buttons = [{ label: 'Close', primary: true, act: tagRenameClose }];
    }
    const cfg = { title: r.step === 'done' ? 'Rename result' : (r.step === 'confirm' ? 'Confirm rename on disk' : 'Renaming…'), sub: 'Folder "' + te.node.name + '"', html: html, msg: '', buttons: buttons, wide: true };
    r.cfg = cfg;
    state.dialog = cfg;
    openDialog(cfg);
  }
  function closeTagRename() {
    const te = state.tagEditor;
    if (!te) { closeDialog(); return; }
    if (te.renames && te.renames.step === 'busy') return;
    te.renames = null;
    showTagEditor();
  }
  async function runTagRename() {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor, r = te && te.renames;
    if (!Tw || !te || !r || r.step !== 'confirm') return;
    const dir = te.node.handle;
    if (!dir) { te.renames = null; te.message = 'This folder has no directory handle with edit access, so FileCraft cannot rename its files. Nothing changed.'; showTagEditor(); return; }
    r.step = 'busy'; renderTagRename();
    const done = [], errors = [];
    const run = await undoStart({ kind: 'move', source: 'tag', dirName: te.node.name, dirHandle: dir, label: 'Rename or move files' }, r.rows.map((x) => ({ oldName: x.oldName, newName: x.newName })));
    for (const x of r.rows) {
      try { await Tw.moveFileInDir(dir, x.oldName, x.newName); done.push({ oldName: x.oldName, newName: x.newName, kind: x.kind }); }
      catch (e) { errors.push(x.oldName + ': ' + ((e && e.message) || String(e))); }
    }
    const result = { done: done, errors: errors };
    r.result = result; r.step = 'done';
    if (run) await run.end(done);
    if (done.length) {
      te.undo.count = (await undoRead()).length;
      te.node.loaded = false; te.node._albumItems = null; te.node._tagsDone = false; te.node._tagsBusy = false; te.node.error = '';
      try { await loadFolderNode(te.node); } catch (e) { /* shown on the next open */ }
      renderMain();
    }
    if (state.tagEditor === te) renderTagRename();
  }
  async function tagRenameClose() {
    const te = state.tagEditor, r = te && te.renames;
    if (!te) { closeDialog(); return; }
    te.renames = null;
    const entry = state.entries.find((x) => x.id === te.entryId) || null;
    const node = te.node;
    if (r && r.result && r.result.done && r.result.done.length && entry) {
      const left = (node.files || []).filter((f) => f.file && ALBUM_EXTS.test(f.name));
      if (!left.length) { state.tagEditor = null; closeDialog(); toast('Files moved to new folders. Open one of the new folders to edit those files or to undo the move.'); return; }
      await openTagEditorDialog(entry, node);
      return;
    }
    showTagEditor();
  }
  function openTagSaveConfirm() {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor;
    if (!te || !Tw || te.running) return;
    const rows = teDirtyRows(te);
    if (!rows.length) { toast('No tag cells are changed.'); return; }
    let html = '<p><strong>Write changed tags into ' + rows.length + ' audio file' + (rows.length === 1 ? '' : 's') + '?</strong></p><p class="fc-dim">FileCraft rewrites the tags and covers of these files on your disk. There is no backup copy. ' + undoNote() + ' An empty cell removes that tag.</p><ul class="fc-rename-confirm">';
    for (const it of rows) {
      html += '<li><b>' + esc(it.name) + '</b><ul class="fc-te-changes">';
      for (const f of teDirtyFields(it)) html += '<li>' + esc(Tw.FIELD_LABELS[f]) + ': ' + (teOrig(it, f) ? esc(teOrig(it, f)) : '<span class="fc-dim">(empty)</span>') + ' → <strong>' + (teVal(it, f) ? esc(teVal(it, f)) : '<span class="fc-dim">(empty)</span>') + '</strong></li>';
      if (it.cover) html += '<li>Cover: ' + (it.cover.mode === 'remove' ? 'remove the cover image' : 'set a new cover image (' + esc(it.cover.text || 'image') + ')') + '</li>';
      html += '</ul></li>';
    }
    html += '</ul>';
    const cfg = { title: 'Confirm tag save on disk', sub: 'Folder "' + te.node.name + '"', html: html, msg: '', buttons: [{ label: 'Back to tag editor', act: closeTagSaveConfirm }, { label: 'Yes, write tags to ' + rows.length + ' file' + (rows.length === 1 ? '' : 's'), primary: true, act: runTagSave }], wide: true };
    te.saveCfg = cfg;
    openDialog(cfg);
  }
  function closeTagSaveConfirm() { if (state.tagEditor) showTagEditor(); }
  async function runTagSave() {
    const A = window.FileCraftAlbums, Tw = window.FileCraftTagWrite, te = state.tagEditor;
    if (!te || !Tw || te.running) return;
    const rows = teDirtyRows(te);
    if (!rows.length) { showTagEditor(); return; }
    const dir = te.node.handle;
    if (!dir) { te.message = 'This folder has no directory handle with edit access. Drop the folder in FileCraft again and keep Allow when the browser asks for edit access. Nothing changed.'; showTagEditor(); return; }
    let perm = 'granted';
    try {
      if (typeof dir.queryPermission === 'function') perm = await dir.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted' && typeof dir.requestPermission === 'function') perm = await dir.requestPermission({ mode: 'readwrite' });
    } catch (e) { perm = 'denied'; }
    if (perm !== 'granted') { te.message = 'FileCraft does not have edit access to this folder. Allow edit access (or drop the folder again), then select Save tags. Nothing changed.'; showTagEditor(); return; }
    te.running = true; te.message = 'Writing tags into ' + rows.length + ' file' + (rows.length === 1 ? '' : 's') + '…'; showTagEditor();
    const done = [], errors = [];
    const run = await undoStart({ kind: 'save', source: 'tag', dirName: te.node.name, dirHandle: dir, label: 'Save tags' });
    for (const it of rows) {
      try {
        if (!it.rec || !it.rec.file) throw new Error('The file cannot be read.');
        const buf = new Uint8Array(await it.rec.file.arrayBuffer());
        const oldTags = Object.assign({}, it.tags || {});
        const covReq = it.cover || null;
        let oldCover = null;
        try { const oc = Tw.readCover(buf); if (oc.ok && oc.cover) oldCover = { bytes: oc.cover.bytes, mime: oc.cover.mime }; } catch (e0) { oldCover = null; }
        const res = Tw.editTags(buf, teMerged(it));
        if (!res.ok) throw new Error(res.error || 'This file cannot hold these tags.');
        let outBytes = res.bytes;
        if (covReq) {
          const cr = Tw.setCover(outBytes, covReq.mode === 'remove' ? null : { bytes: covReq.bytes, mime: covReq.mime });
          if (!cr.ok) throw new Error(cr.error || 'The cover cannot be written into this file.');
          outBytes = cr.bytes;
        }
        const fh = await dir.getFileHandle(it.name, { create: false });
        const w = await fh.createWritable();
        await w.write(outBytes);
        await w.close();
        let nf = null;
        try { nf = await fh.getFile(); } catch (e2) { nf = null; }
        clearCoverCache(it.rec);
        if (nf) { it.rec.file = nf; it.rec.size = nf.size || 0; it.rec.mtime = nf.lastModified || it.rec.mtime; }
        const parsed = A ? A.parseTags(outBytes) : {};
        it.rec.tags = parsed; it.tags = Object.assign({}, parsed); it.edits = {}; it.cover = null;
        if (run) await run.add({ name: it.name, oldTags: oldTags, oldCover: oldCover, coverChanged: !!covReq });
        done.push(it.name + ' — ' + res.format);
      } catch (e) { errors.push(it.name + ': ' + ((e && e.message) || String(e))); }
    }
    te.running = false;
    clearFolderCoverCache(te.node);
    te.node._tagsDone = true; te.node._tagsBusy = false;
    {
      const cnt = await undoPush(run);
      if (cnt >= 0) te.undo.count = cnt;
    }
    if (te.cover) { teCoverRevoke(te.cover); te.cover = null; }
    if (done.length) { const fmts = []; done.forEach((d) => { const f = d.split(' — ')[1]; if (fmts.indexOf(f) < 0) fmts.push(f); }); te.message = 'Saved tags into ' + done.length + ' file' + (done.length === 1 ? '' : 's') + ' (' + fmts.join(', ') + ').' + (errors.length ? ' ' + errors.length + ' not saved: ' + errors.join('; ') : ''); }
    else te.message = 'No tags were saved. ' + errors.join('; ');
    renderMain();
    if (state.tagEditor === te) showTagEditor();
  }
  function tagEditorFnAdd() {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor;
    if (!te || !Tw) return;
    const t = tagEditorTools(te), fn = t.fn || '';
    te.toolsOpen = true;
    const a1 = String(t.arg1 || ''), a2 = String(t.arg2 || '');
    let step = null;
    if (fn === 'replace') { if (!a1) { te.message = 'Type the text to find in the first box, then select Add step.'; syncTagEditorDialog(); return; } step = { fn: 'replace', find: a1, with: a2, cs: !!t.cs, field: t.field }; }
    else if (fn === 'regex') {
      if (!a1) { te.message = 'Type the regular expression in the first box, then select Add step.'; syncTagEditorDialog(); return; }
      try { new RegExp(a1, 'g' + (t.cs ? '' : 'i')); } catch (e) { te.message = 'Bad regular expression: ' + ((e && e.message) || String(e)); syncTagEditorDialog(); return; }
      step = { fn: 'regex', pattern: a1, with: a2, flags: 'g' + (t.cs ? '' : 'i'), field: t.field };
    }
    else if (fn === 'trim') step = { fn: 'trim', field: t.field };
    else if (fn.indexOf('case-') === 0) step = { fn: 'case', mode: fn.slice(5), field: t.field };
    else if (fn === 'prefix') { if (!a1) { te.message = 'Type the text to add at the start in the first box, then select Add step.'; syncTagEditorDialog(); return; } step = { fn: 'prefix', text: a1, field: t.field }; }
    else if (fn === 'suffix') { if (!a1) { te.message = 'Type the text to add at the end in the first box, then select Add step.'; syncTagEditorDialog(); return; } step = { fn: 'suffix', text: a1, field: t.field }; }
    if (!step) return;
    te.steps.push(step);
    te.message = 'Step added (' + tagStepText(step) + '). Select Apply steps to cells to run the ' + te.steps.length + ' step' + (te.steps.length === 1 ? '' : 's') + ' on the tag cells.';
    syncTagEditorDialog();
  }
  function tagEditorStepDel(i) {
    const te = state.tagEditor;
    if (!te || !te.steps[i]) return;
    te.steps.splice(i, 1);
    te.toolsOpen = true;
    syncTagEditorDialog();
  }
  function tagEditorFnApply() {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor;
    if (!te || !Tw || !te.steps.length) return;
    te.toolsOpen = true;
    let cells = 0, files = 0;
    try {
      for (const it of te.files) {
        const before = teMerged(it);
        const after = Tw.applySteps(before, te.steps);
        let hit = false;
        for (const f of Tw.FIELDS) {
          const b = String(before[f] || ''), a = String(after[f] || '');
          if (a === b) continue;
          it.edits[f] = a;
          cells++; hit = true;
        }
        if (hit) files++;
      }
    } catch (e) { te.message = 'The steps did not run: ' + ((e && e.message) || String(e)); syncTagEditorDialog(); return; }
    te.message = files ? 'Ran ' + te.steps.length + ' step' + (te.steps.length === 1 ? '' : 's') + ' on the cells: ' + cells + ' cell' + (cells === 1 ? '' : 's') + ' in ' + files + ' file' + (files === 1 ? '' : 's') + ' changed. Select Save tags to write them into the files.' : 'The steps did not change any tag cell.';
    syncTagEditorDialog();
  }
  function tagEditorActionLoad() {
    const te = state.tagEditor;
    if (!te) return;
    te.toolsOpen = true;
    const name = tagEditorTools(te).saved || '';
    const a = tagActionsAll().find((x) => x.name === name);
    if (!a) { te.message = 'Pick a saved Action first.'; syncTagEditorDialog(); return; }
    te.steps = a.steps.map((s) => Object.assign({}, s));
    te.message = 'Loaded Action "' + a.name + '" (' + te.steps.length + ' step' + (te.steps.length === 1 ? '' : 's') + '). Select Apply steps to cells to run it.';
    syncTagEditorDialog();
  }
  function tagEditorActionSave() {
    const te = state.tagEditor;
    if (!te) return;
    const t = tagEditorTools(te);
    te.toolsOpen = true;
    const name = String(t.actionName || '').trim();
    if (!name) { te.message = 'Type a name for the Action in the Action name box.'; syncTagEditorDialog(); return; }
    if (!te.steps.length) { te.message = 'Add at least one step before you save the Action.'; syncTagEditorDialog(); return; }
    const list = tagActionsAll();
    const steps = te.steps.map((s) => Object.assign({}, s));
    const i = list.findIndex((x) => x.name.toLowerCase() === name.toLowerCase());
    if (i >= 0) list[i] = { name: name, steps: steps }; else list.push({ name: name, steps: steps });
    tagActionsSave(list);
    t.saved = name;
    te.message = 'Saved Action "' + name + '" in this browser (' + steps.length + ' step' + (steps.length === 1 ? '' : 's') + ').';
    syncTagEditorDialog();
  }
  function tagEditorActionDel() {
    const te = state.tagEditor;
    if (!te) return;
    const t = tagEditorTools(te);
    te.toolsOpen = true;
    const name = String(t.saved || '').trim();
    if (!name) { te.message = 'Pick a saved Action to delete first.'; syncTagEditorDialog(); return; }
    const list = tagActionsAll().filter((x) => x.name !== name);
    tagActionsSave(list);
    t.saved = (list[0] && list[0].name) || '';
    te.message = 'Deleted Action "' + name + '" from this browser.';
    syncTagEditorDialog();
  }
  function tagEditorKeySave() {
    const te = state.tagEditor;
    if (!te) return;
    acoustidKeySet(tagEditorTools(te).key);
    te.toolsOpen = true;
    te.message = acoustidKey() ? 'AcoustID key saved in this browser.' : 'AcoustID key removed.';
    syncTagEditorDialog();
  }
  let chromaprintLoad = null;
  function loadChromaprint() {
    /* Chromaprint (AcoustID fingerprint) compiled to WebAssembly: @unimusic/chromaprint 0.1.4 (MIT),
       vendored in js/vendor/chromaprint/ (index.js, chromaprint.js, chromaprint.wasm). No CDN. It loads only on first use. */
    if (chromaprintLoad) return chromaprintLoad;
    chromaprintLoad = (async () => {
      const url = new URL('./js/vendor/chromaprint/index.js', document.baseURI).href;
      const mod = await import(url);
      if (typeof mod.processAudioFile !== 'function') throw new Error('The Chromaprint module did not load.');
      return mod.processAudioFile;
    })().catch((e) => { chromaprintLoad = null; throw e; });
    return chromaprintLoad;
  }
  function acoustidCandidates(json) {
    const out = [];
    const results = (json && json.results) || [];
    for (const r of results) {
      for (const rec of r.recordings || []) {
        if (!rec || !rec.title) continue;
        const artist = (rec.artists || []).map((a) => (a.name || '') + (a.joinphrase || '')).join('').trim();
        let album = '', year = '', releaseId = '', releaseGroupId = '';
        for (const rg of rec.releasegroups || []) {
          if (rg && rg.id && !releaseGroupId) releaseGroupId = rg.id;
          if (!album && rg && rg.title) album = rg.title;
          for (const rel of (rg && rg.releases) || []) {
            const y = String((rel && rel.date) || '').match(/(?:19|20)\d{2}/);
            if (y && !year) year = y[0];
            if (rel && rel.id && !releaseId) releaseId = rel.id;
          }
        }
        const artistId = (rec.artists || []).map((a) => a && a.id).filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(' / ');
        const cand = { score: Number(r.score) || 0, title: rec.title, artist: artist, album: album, year: year, recordingId: rec.id || '', releaseId: releaseId, releaseGroupId: releaseGroupId, artistId: artistId };
        if (!out.some((c) => c.title === cand.title && c.artist === cand.artist && c.album === cand.album)) out.push(cand);
        if (out.length >= 5) break;
      }
      if (out.length >= 5) break;
    }
    return out.slice(0, 3);
  }
  /* Decode the file, make a Chromaprint fingerprint and ask AcoustID. Only the fingerprint, the length and the key go to acoustid.org. */
  async function acoustidIdentify(file, key) {
    if (!file || typeof file.arrayBuffer !== 'function') throw new Error('This file cannot be read in this browser.');
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('This browser cannot decode audio (no AudioContext).');
    const ab = await file.arrayBuffer();
    let duration = 0;
    try {
      const actx = new AC();
      let audio = null;
      try { audio = await new Promise((res, rej) => { let p; try { p = actx.decodeAudioData(ab.slice(0), res, rej); } catch (e) { rej(e); } if (p && typeof p.then === 'function') p.then(res, rej); }); }
      finally { try { if (actx.close) actx.close(); } catch (e) { /* ignore */ } }
      if (audio && audio.length) duration = audio.duration || (audio.length / audio.sampleRate) || 0;
    } catch (e) { duration = 0; }
    if (!duration) throw new Error('This browser cannot decode the audio in this file.');
    const processAudioFile = await loadChromaprint();
    let print = '';
    for await (const fp of processAudioFile(ab.slice(0))) { print = fp; break; }
    if (!print) throw new Error('Chromaprint made no fingerprint from this audio.');
    const dur = Math.max(1, Math.round(duration));
    const body = new URLSearchParams();
    body.set('client', key); body.set('duration', String(dur)); body.set('fingerprint', print);
    body.set('meta', 'recordings recordingids releasegroups releasegroupids releases releaseids artists artistids tracks'); body.set('format', 'json');
    let resp;
    try { resp = await fetch('https://api.acoustid.org/v2/lookup', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() }); }
    catch (e) { throw new Error('AcoustID did not answer with browser access. Check the network or the content blocker.'); }
    let json = null;
    try { json = await resp.json(); } catch (e) { json = null; }
    if (json && json.status === 'error') {
      const msg = (json.error && json.error.message) || 'unknown error';
      if (/api key|client/i.test(msg)) throw new Error('AcoustID did not accept the key. Check the AcoustID key in the Key box (free key at acoustid.org/new-application).');
      throw new Error('AcoustID said: ' + msg);
    }
    if (!resp.ok || !json || json.status !== 'ok') throw new Error('AcoustID did not answer (HTTP ' + (resp ? resp.status : '?') + ').');
    return { json: json, duration: dur };
  }
  async function runTagAcoustid(index) {
    const te = state.tagEditor, Tw = window.FileCraftTagWrite;
    const it = te && te.files[index];
    if (!te || !it || !Tw || it.busy) return;
    const key = String(acoustidKey() || tagEditorTools(te).key || '').trim();
    if (!key) { te.toolsOpen = true; te.message = 'Add an AcoustID key first (free key at acoustid.org/new-application), select Save key, then select AcoustID again.'; syncTagEditorDialog(); return; }
    if (!it.rec || !it.rec.file || typeof it.rec.file.arrayBuffer !== 'function') { it.error = 'This file cannot be read in this browser.'; syncTagEditorDialog(); return; }
    it.busy = true; it.error = ''; it.res = null;
    syncTagEditorDialog();
    try {
      const r = await acoustidIdentify(it.rec.file, key);
      it.res = { cands: acoustidCandidates(r.json), note: 'duration ' + r.duration + ' s' };
    } catch (e) { it.error = (e && e.message) || String(e); }
    it.busy = false;
    if (state.tagEditor === te) syncTagEditorDialog();
  }
  /* Put one AcoustID match into the cells of a row (title, artist, album, year and the MusicBrainz IDs it has). */
  function acoustidFillEdits(it, c) {
    if (!it || !c) return;
    if (c.title) it.edits.title = c.title;
    if (c.artist) it.edits.artist = c.artist;
    if (c.album) it.edits.album = c.album;
    if (c.year) it.edits.year = c.year;
    if (c.recordingId) it.edits.musicbrainzTrackId = c.recordingId;
    if (c.releaseId) it.edits.musicbrainzReleaseId = c.releaseId;
    if (c.releaseGroupId) it.edits.musicbrainzReleaseGroupId = c.releaseGroupId;
    if (c.artistId) it.edits.musicbrainzArtistId = c.artistId;
  }
  /* ---------- BPM: measure the tempo in the browser from the decoded audio (js/bpm.js) and fill the BPM cell ---------- */
  async function decodeAudioMono(file) {
    if (!file || typeof file.arrayBuffer !== 'function') throw new Error('This file cannot be read in this browser.');
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('This browser cannot decode audio (no AudioContext).');
    const ab = await file.arrayBuffer();
    const actx = new AC();
    let audio = null;
    try {
      audio = await new Promise((res, rej) => { let p; try { p = actx.decodeAudioData(ab.slice(0), res, rej); } catch (e) { rej(e); } if (p && typeof p.then === 'function') p.then(res, rej); });
    } catch (e) { throw new Error('This browser cannot decode the audio in this file.'); }
    finally { try { if (actx.close) actx.close(); } catch (e) { /* ignore */ } }
    if (!audio || !audio.length) throw new Error('This browser cannot decode the audio in this file.');
    const ch = audio.numberOfChannels || 1, len = audio.length, sr = audio.sampleRate;
    const mono = new Float32Array(len);
    for (let c = 0; c < ch; c++) { const d = audio.getChannelData(c); for (let i = 0; i < len; i++) mono[i] += d[i] || 0; }
    if (ch > 1) for (let i = 0; i < len; i++) mono[i] /= ch;
    return { mono: mono, sampleRate: sr, duration: audio.duration || len / sr };
  }
  async function tagBpmOne(it) {
    const Bpm = window.FileCraftBpm;
    if (!Bpm) throw new Error('The BPM tool is not loaded. Reload the page and try again.');
    const a = await decodeAudioMono(it.rec && it.rec.file);
    const r = Bpm.analyze(a.mono, a.sampleRate);
    if (!r.ok) throw new Error(r.error || 'FileCraft could not find a beat in this audio.');
    it.edits.bpm = String(r.bpm);
    return r;
  }
  async function runTagBpm(index) {
    const te = state.tagEditor, it = te && te.files[index];
    if (!te || !it || it.busy || te.running) return;
    it.busy = true; it.busyText = 'Measuring BPM…';
    syncTagEditorDialog();
    let err = '';
    try { await tagBpmOne(it); } catch (e) { err = (e && e.message) || String(e); }
    it.busy = false; it.busyText = '';
    if (state.tagEditor === te) {
      te.message = err ? ('BPM for "' + it.name + '": ' + err) : ('BPM for "' + it.name + '": ' + teVal(it, 'bpm') + ' (not saved yet — select Save tags…).');
      syncTagEditorDialog();
    }
  }
  async function runTagBpmAll() {
    const te = state.tagEditor;
    if (!te || te.running) return;
    const todo = te.files.filter((it) => !String(teVal(it, 'bpm') || '').trim());
    if (!todo.length) { te.message = 'Every row already has a BPM value. Select BPM on a row to measure it again, or type a new value in the cell.'; syncTagEditorDialog(); return; }
    te.running = true;
    const failed = [];
    let set = 0;
    for (let k = 0; k < todo.length; k++) {
      if (state.tagEditor !== te) break;
      const it = todo[k];
      it.busy = true; it.busyText = 'Measuring BPM…';
      te.message = 'Measuring BPM (' + (k + 1) + ' of ' + todo.length + '): ' + it.name + '…';
      syncTagEditorDialog();
      try { await tagBpmOne(it); set++; } catch (e) { failed.push(it.name + ': ' + ((e && e.message) || String(e))); }
      it.busy = false; it.busyText = '';
    }
    te.running = false;
    if (state.tagEditor === te) {
      te.message = 'Set BPM in ' + set + ' row' + (set === 1 ? '' : 's') + ' (not saved yet — select Save tags…).' + (failed.length ? ' ' + failed.length + ' could not be measured: ' + failed.join('; ') : '');
      renderMain();
      syncTagEditorDialog();
    }
  }
  function tagEditorUseAcoustid(index, candIndex) {
    const te = state.tagEditor, it = te && te.files[index];
    if (!te || !it || !it.res || !it.res.cands) return;
    const c = it.res.cands[candIndex];
    if (!c) return;
    acoustidFillEdits(it, c);
    te.message = 'Put the AcoustID match for "' + it.name + '" into the cells (' + [c.title, c.artist, c.album, c.year].filter(Boolean).join(' · ') + '). Select Save tags to write them into the file.';
    syncTagEditorDialog();
  }
  /* ---------- folder-wide AcoustID scan: fingerprint every file, fill the cells from the best match ---------- */
  function openTagScan() {
    const te = state.tagEditor;
    if (!te || te.running) return;
    const key = String(acoustidKey() || tagEditorTools(te).key || '').trim();
    const d = { step: key ? 'confirm' : 'nokey', stop: false, stopped: false, done: 0, matched: 0, none: 0, errors: 0, total: te.files.length, cfg: null };
    te.scan = d;
    renderTagScan();
  }
  function renderTagScan() {
    const te = state.tagEditor, d = te && te.scan;
    if (!d) return;
    let html = '', buttons = [];
    const sub = 'Folder "' + te.node.name + '" · ' + te.files.length + ' audio file' + (te.files.length === 1 ? '' : 's');
    if (d.step === 'nokey') {
      html = '<p><strong>Add an AcoustID key first.</strong></p><p class="fc-dim">A free key is at <a href="https://acoustid.org/new-application" target="_blank" rel="noopener">acoustid.org/new-application</a>. Open <b>Masks, functions and Actions, AcoustID</b> in the tag editor, paste the key into the AcoustID key box and select Save key. Then select Scan folder with AcoustID again.</p>';
      buttons = [{ label: 'Back to tag editor', primary: true, act: tagScanClose }];
    } else if (d.step === 'confirm') {
      html = '<p><strong>Scan ' + d.total + ' audio file' + (d.total === 1 ? '' : 's') + ' with AcoustID?</strong></p><p class="fc-dim">For each file FileCraft decodes the audio, makes a Chromaprint fingerprint in this browser and sends only the fingerprint, the length and your key to acoustid.org. Each match fills title, artist, album, year and the MusicBrainz IDs in the cells when AcoustID gives them. Nothing is written to your files until you select Save tags. The scan runs one file at a time and needs about one second per file.</p>';
      buttons = [{ label: 'Back to tag editor', act: tagScanClose }, { label: 'Yes, scan ' + d.total + ' file' + (d.total === 1 ? '' : 's'), primary: true, act: runTagScan }];
    } else if (d.step === 'running') {
      html = '<p id="fc-te-scan-prog">Scanning…</p><p class="fc-dim" id="fc-te-scan-stat"></p><p class="fc-dim">Nothing is written to your files until you select Save tags.</p>';
      buttons = [{ label: 'Stop scanning', act: () => { d.stop = true; } }];
    } else {
      html = '<p><strong>' + (d.stopped ? 'Scan stopped after ' : 'Scanned ') + d.done + ' of ' + d.total + ' file' + (d.total === 1 ? '' : 's') + '.</strong></p><p>' + d.matched + ' matched, ' + d.none + ' with no match, ' + d.errors + ' error' + (d.errors === 1 ? '' : 's') + '.</p>';
      html += d.matched ? '<p class="fc-dim">The cells of the matched rows are filled in the tag editor (the first match of each file). Check them, change a row by hand if needed, then select Save tags.</p>' : '<p class="fc-dim">No cells were changed.</p>';
      buttons = [{ label: 'Back to tag editor', primary: true, act: tagScanClose }];
    }
    const cfg = { title: 'Scan folder with AcoustID', sub: sub, html: html, msg: '', buttons: buttons, wide: true };
    d.cfg = cfg; te.scanCfg = cfg; state.dialog = cfg; openDialog(cfg);
  }
  async function runTagScan() {
    const te = state.tagEditor, d = te && te.scan;
    if (!te || !d) return;
    const key = String(acoustidKey() || tagEditorTools(te).key || '').trim();
    if (!key) { d.step = 'nokey'; renderTagScan(); return; }
    if (te.running) return;
    d.step = 'running'; d.stop = false; d.stopped = false; d.done = 0; d.matched = 0; d.none = 0; d.errors = 0; d.total = te.files.length;
    te.running = true;
    const cfg = { title: 'Scan folder with AcoustID', sub: 'Folder "' + te.node.name + '"', html: '<p id="fc-te-scan-prog">Scanning…</p><p class="fc-dim" id="fc-te-scan-stat"></p><p class="fc-dim">Nothing is written to your files until you select Save tags.</p>', msg: '', buttons: [{ label: 'Stop scanning', act: () => { d.stop = true; } }], wide: true };
    d.cfg = cfg; te.scanCfg = cfg; state.dialog = cfg; openDialog(cfg);
    const scanUpdate = () => {
      const p = $('fc-te-scan-prog'), s = $('fc-te-scan-stat');
      if (p) p.textContent = 'Scanning ' + Math.min(d.done + 1, d.total) + ' of ' + d.total + ': ' + (te.files[d.done] ? te.files[d.done].name : '');
      if (s) s.textContent = d.matched + ' matched · ' + d.none + ' no match · ' + d.errors + ' error' + (d.errors === 1 ? '' : 's') + ' · ' + d.done + ' of ' + d.total + ' done';
    };
    for (let i = 0; i < te.files.length; i++) {
      if (state.tagEditor !== te || te.scan !== d || d.stop) break;
      const it = te.files[i];
      d.done = i;
      scanUpdate();
      if (!it.rec || !it.rec.file) { d.errors++; d.done = i + 1; continue; }
      it.busy = true; it.error = '';
      try {
        const r = await acoustidIdentify(it.rec.file, key);
        const cands = acoustidCandidates(r.json);
        it.res = { cands: cands, note: 'duration ' + r.duration + ' s' };
        if (cands.length) { acoustidFillEdits(it, cands[0]); d.matched++; } else d.none++;
      } catch (e) { it.error = (e && e.message) || String(e); d.errors++; }
      it.busy = false;
      d.done = i + 1;
      scanUpdate();
    }
    te.running = false;
    d.stopped = !!d.stop && d.done < d.total;
    d.step = 'done';
    renderTagScan();
  }
  function tagScanClose() {
    const te = state.tagEditor;
    if (!te) { closeDialog(); return; }
    const d = te.scan;
    te.scan = null; te.scanCfg = null;
    if (d && d.step === 'done' && (d.matched || d.errors)) te.message = 'AcoustID scan: ' + d.matched + ' matched, ' + d.none + ' no match, ' + d.errors + ' error' + (d.errors === 1 ? '' : 's') + '. Review the cells, then select Save tags.';
    showTagEditor();
  }
  /* ---------- fill cells from one MusicBrainz release (all rows, with MusicBrainz IDs and sort names) ---------- */
  function tagReleaseDefaultQuery(te) {
    for (const it of te.files) {
      const m = teMerged(it);
      if (m.album) return [m.albumArtist || m.artist || '', m.album].filter(Boolean).join(' ');
    }
    return '';
  }
  function openTagRelease() {
    const te = state.tagEditor;
    if (!te || te.running) return;
    const d = { step: 'query', q: tagReleaseDefaultQuery(te), res: null, picked: '', rel: null, rows: null, busy: false, error: '', cfg: null, amazonQ: '', asin: '', linkText: '', productUrl: '' };
    te.release = d;
    renderTagRelease();
  }
  function renderTagRelease() {
    const te = state.tagEditor, d = te && te.release;
    if (!d) return;
    let html = '', buttons = [];
    const sub = 'Folder "' + te.node.name + '" · ' + te.files.length + ' audio file' + (te.files.length === 1 ? '' : 's');
    if (d.step === 'query') {
      html = '<p>Find the MusicBrainz release, then select it. FileCraft fills these cells for all rows: title, artist, album artist, album, track, disc, year, label, record number, genre, the MusicBrainz IDs and the sort names. Nothing is written to your files until you select <strong>Save tags</strong> in the tag editor.</p>' +
        '<div class="fc-album-srcbar"><label for="fc-te-release-q">Search MusicBrainz</label><input id="fc-te-release-q" value="' + esc(d.q) + '" placeholder="Artist - Album" autocomplete="off" spellcheck="false"><button class="btn sm" type="button" data-action="te-release-search"' + (d.busy ? ' disabled' : '') + '>' + (d.busy ? 'Searching…' : 'Search') + '</button></div>' +
        '<div class="fc-album-srcbar"><label for="fc-te-amazon-q">Amazon link</label><input id="fc-te-amazon-q" value="' + esc(d.amazonQ || '') + '" placeholder="Paste an Amazon album link or ASIN (optional)" autocomplete="off" spellcheck="false"><button class="btn sm" type="button" data-action="te-release-amazon"' + (d.busy ? ' disabled' : '') + '>Use link</button></div>' +
        (d.asin ? '<div class="fc-dim">Amazon ASIN ' + esc(d.asin) + (d.linkText ? ' · link text: "' + esc(d.linkText) + '"' : '') + (d.productUrl ? ' · <a href="' + esc(d.productUrl) + '" target="_blank" rel="noopener">Open on Amazon</a>' : '') + '. Search uses this ASIN on MusicBrainz' + (d.linkText ? ', then the link text' : '') + '.</div>' : '') +
        '<div class="fc-dim">Only the search text (or the Amazon ASIN) goes to MusicBrainz. Tracks match by track and disc number; files with no track number take the other tracks in release order. A web page cannot read Amazon pages; paste the link from the Amazon page you have open and FileCraft uses its ASIN.</div>';
      if (d.busy && d.retry) html += '<div class="fc-album-note" id="fc-te-rel-retry">' + esc(d.retry) + '</div>';
      if (d.error) html += '<div class="fc-rename-err">' + esc(d.error) + '</div>';
      if (d.res) {
        if (!d.res.candidates || !d.res.candidates.length) html += '<p class="fc-dim">' + esc(d.res.note || 'MusicBrainz has no release for this search.') + '</p>';
        else {
          html += '<div class="fc-dim">' + d.res.candidates.length + ' result' + (d.res.candidates.length === 1 ? '' : 's') + ' from MusicBrainz:</div>';
          d.res.candidates.forEach((c) => {
            const meta = [c.type, (c.tracks || 0) + ' track' + (c.tracks === 1 ? '' : 's'), c.year, c.country, c.label, c.catno ? 'Cat ' + c.catno : ''].filter(Boolean).join(' · ');
            html += '<div class="fc-album-srcbar"><span><strong>' + esc((c.artist || '?') + ' — ' + (c.title || '?')) + '</strong> <span class="fc-dim">' + esc(meta) + '</span></span><button class="btn sm" type="button" data-action="te-release-pick" data-id="' + esc(c.id) + '"' + (d.busy ? ' disabled' : '') + '>' + (d.picked === c.id && d.busy ? 'Loading…' : 'Use this release') + '</button></div>';
          });
        }
      }
      buttons = [{ label: 'Back to tag editor', primary: true, act: tagReleaseClose }];
    } else if (d.step === 'busy') {
      html = '<p>Loading the release and its tracks from MusicBrainz…</p>';
      buttons = [{ label: 'Loading…' }];
    } else if (d.step === 'confirm') {
      const rel = d.rel, rows = d.rows || [];
      const matched = rows.filter((x) => x.track);
      html = '<p><strong>' + esc(rel.artist + ' — ' + rel.title) + '</strong> <span class="fc-dim">' + esc([rel.type, rel.year, rel.label, rel.catno ? 'Cat ' + rel.catno : '', rel.genres].filter(Boolean).join(' · ')) + '</span></p>';
      html += '<p class="fc-dim">' + matched.length + ' of ' + rows.length + ' file' + (rows.length === 1 ? '' : 's') + ' matched a track. Select Fill cells to put the tags into the editor cells. Nothing is written to your files until you select Save tags.</p><table class="fc-te-reltable"><thead><tr><th>File</th><th>Track</th><th>Title</th><th>Artist</th><th>Cells that change</th></tr></thead><tbody>';
      rows.forEach((x) => {
        const t = x.track;
        html += '<tr><td class="fc-tagfile">' + esc(x.name) + '</td>' + (t ? '<td>' + t.disc + '-' + t.number + '</td><td>' + esc(t.title) + '</td><td>' + esc(t.artist) + '</td><td class="fc-dim">' + esc(x.changes.map((s) => s.label).join(', ') || 'no change') + '</td>' : '<td colspan="4" class="fc-dim">No track matched — this file stays as it is.</td>') + '</tr>';
      });
      html += '</tbody></table>';
      if (d.error) html += '<div class="fc-rename-err">' + esc(d.error) + '</div>';
      buttons = [{ label: 'Back to search', act: () => { d.step = 'query'; d.rel = null; d.rows = null; d.error = ''; renderTagRelease(); } }, { label: 'Fill cells (' + matched.length + ')', primary: true, act: runTagReleaseApply }];
    }
    const cfg = { title: 'Fill tags from a MusicBrainz release', sub: sub, html: html, msg: '', buttons: buttons, wide: true };
    d.cfg = cfg; te.releaseCfg = cfg; state.dialog = cfg; openDialog(cfg);
  }
  async function runTagReleaseSearch() {
    const te = state.tagEditor, d = te && te.release, A = window.FileCraftAlbums;
    if (!te || !d || d.busy || !A) return;
    const q = String(d.q || '').trim(), asin = String(d.asin || '').trim();
    if (!q && !asin) { d.error = 'Type an artist and album name, or paste an Amazon link, then select Search.'; renderTagRelease(); return; }
    d.busy = true; d.error = ''; d.res = null; d.picked = ''; d.retry = '';
    renderTagRelease();
    const onRetryRel = (info) => { if (state.tagEditor !== te || te.release !== d) return; d.retry = retryText(info); renderTagRelease(); };
    const okCand = (c) => c && c.source === 'MusicBrainz' && /^[0-9a-f-]{36}$/i.test(String(c.id || ''));
    try {
      let cands = [], note = '';
      if (asin) {
        const res = await A.lookup({ asin: asin }, { source: 'musicbrainz', limit: 8, onRetry: onRetryRel });
        if (state.tagEditor !== te || te.release !== d) return;
        cands = (res.candidates || []).filter(okCand);
        if (!cands.length && res.note) note = res.note;
      }
      if (!cands.length && q && q !== asin) {
        const res2 = await A.lookup({ text: q }, { source: 'musicbrainz', limit: 8, onRetry: onRetryRel });
        if (state.tagEditor !== te || te.release !== d) return;
        const c2 = (res2.candidates || []).filter(okCand);
        if (c2.length) { cands = c2; note = asin && d.linkText ? 'No MusicBrainz release has Amazon ASIN ' + asin + '. Results come from the link text "' + q + '".' : (res2.note || ''); }
        else if (!note) note = res2.note || '';
      }
      d.res = { source: 'MusicBrainz', candidates: cands, note: cands.length ? note : (note || 'MusicBrainz has no release for this search.') };
    } catch (e) { d.error = (e && e.message) || String(e); }
    d.busy = false; d.retry = '';
    renderTagRelease();
  }
  function tagReleaseAmazon() {
    const te = state.tagEditor, d = te && te.release, A = window.FileCraftAlbums;
    if (!te || !d || d.busy || !A) return;
    const p = A.parseAmazon(d.amazonQ || '');
    d.error = '';
    if (!p) { d.error = 'That is not an Amazon link or ASIN. Open the album on Amazon, copy the link in the address bar and paste it here.'; renderTagRelease(); return; }
    if (p.kind === 'image') { d.error = 'That is an Amazon image link. Use Amazon link… in the Cover panel (Tag editor → Cover) to set it as the cover.'; renderTagRelease(); return; }
    if (!p.asin) { d.error = 'The link has no Amazon ASIN. Open one album page on Amazon (the address has /dp/ or /albums/ and an ASIN) and copy that link.'; renderTagRelease(); return; }
    d.asin = p.asin; d.productUrl = p.productUrl || p.url; d.linkText = p.text || '';
    if (p.text) d.q = p.text;
    runTagReleaseSearch();
  }
  function releaseFills(rel, t) {
    const A = window.FileCraftAlbums, Tw = window.FileCraftTagWrite;
    const list = (rel && rel.tracks) || [];
    const myDisc = Number(t.disc) || 1;
    const maxDisc = list.reduce((m, x) => Math.max(m, Number(x.disc) || 1), 1);
    const onDisc = list.filter((x) => (Number(x.disc) || 1) === myDisc && x.number).length;
    const track = t.number ? Tw.formatTrack(String(t.number) + (onDisc > 1 ? '/' + onDisc : '')) : '';
    const disc = Tw.formatDisc(myDisc + '/' + maxDisc);
    return {
      title: t.title, artist: t.artist, albumArtist: rel.artist, album: rel.title,
      track: track, disc: disc, year: rel.year, label: rel.label, catno: rel.catno, genre: rel.genres,
      musicbrainzTrackId: t.trackId, musicbrainzReleaseId: rel.id, musicbrainzReleaseTrackId: t.releaseTrackId, musicbrainzReleaseGroupId: rel.releaseGroupId,
      musicbrainzArtistId: t.artistId, musicbrainzAlbumArtistId: rel.artistId,
      titleSort: A.sortName(t.title), artistSort: t.artistSort || A.sortName(t.artist), albumArtistSort: rel.artistSort || A.sortName(rel.artist), albumSort: A.sortName(rel.title),
    };
  }
  async function runTagReleasePick(id) {
    const te = state.tagEditor, d = te && te.release, A = window.FileCraftAlbums, Tw = window.FileCraftTagWrite;
    if (!te || !d || d.busy || !A || !Tw) return;
    d.busy = true; d.error = ''; d.picked = id; d.step = 'busy';
    renderTagRelease();
    const rel = await A.mbRelease(id, {});
    if (state.tagEditor !== te || te.release !== d) return;
    d.busy = false;
    if (!rel || !rel.ok) { d.step = 'query'; d.error = (rel && rel.error) || 'MusicBrainz gave no release.'; renderTagRelease(); return; }
    const files = te.files.map((it) => { const m = teMerged(it); return { track: m.track || '', disc: m.disc || '' }; });
    const matched = A.matchReleaseFiles(rel, files);
    d.rel = rel;
    d.rows = te.files.map((it, i) => {
      const t = matched[i] || null;
      const fills = t ? releaseFills(rel, t) : {};
      const changes = [];
      for (const f of Object.keys(fills)) {
        const nv = Tw.clean(fills[f]);
        if (!nv) continue;
        if (teVal(it, f) !== nv) changes.push({ field: f, value: nv, label: Tw.FIELD_LABELS[f] || f });
      }
      return { name: it.name, track: t, fills: fills, changes: changes };
    });
    d.step = 'confirm';
    renderTagRelease();
  }
  function runTagReleaseApply() {
    const te = state.tagEditor, d = te && te.release;
    if (!te || !d || !d.rows || !d.rel) return;
    let rows = 0, cells = 0;
    d.rows.forEach((x, i) => {
      const it = te.files[i];
      if (!it || !x.track) return;
      x.changes.forEach((c) => { it.edits[c.field] = c.value; cells++; });
      rows++;
    });
    te.release = null; te.releaseCfg = null;
    te.message = rows ? 'Filled ' + cells + ' cell' + (cells === 1 ? '' : 's') + ' in ' + rows + ' row' + (rows === 1 ? '' : 's') + ' from MusicBrainz release "' + d.rel.artist + ' — ' + d.rel.title + '". Check the cells, then select Save tags.' : 'No track matched, so no cells changed.';
    showTagEditor();
  }
  function tagReleaseClose() {
    const te = state.tagEditor;
    if (!te) { closeDialog(); return; }
    te.release = null; te.releaseCfg = null;
    showTagEditor();
  }
  /* ---------- undo the last tag save or move (works after a reload while the browser keeps the folder access) ---------- */
  function undoOldTagsText(t) {
    const o = t || {};
    const bits = [];
    for (const f of ['title', 'artist', 'album', 'year', 'track']) { if (o[f]) bits.push((f === 'title' ? '' : f + ' ') + '"' + o[f] + '"'); }
    return bits.length ? bits.join(', ') : 'no tags';
  }
  async function openTagUndoConfirm() {
    const te = state.tagEditor;
    if (!te || te.running || te.undo.busy) return;
    let list = [];
    try { list = await undoRead(); } catch (e) { list = []; }
    const op = list[list.length - 1];
    if (!op) { te.message = 'Nothing to undo.'; te.undo.count = 0; syncTagEditorDialog(); return; }
    let html = '<p><strong>Undo the last ' + (op.kind === 'save' ? 'tag save' : 'file move') + ' in folder "' + esc(op.dirName || '?') + '"?</strong></p>';
    const opItems = op.items.filter((x) => !x.undone);
    if (op.kind === 'save') {
      html += '<p class="fc-dim">FileCraft writes the old tags back into ' + opItems.length + ' file' + (opItems.length === 1 ? '' : 's') + '. Changes made to these files after that save are lost.</p><ul class="fc-rename-confirm">';
      opItems.forEach((x) => { html += '<li><b>' + esc(x.name) + '</b>: ' + esc(undoOldTagsText(x.oldTags)) + (x.coverChanged ? ' · cover ' + (x.oldCover ? 'back to the old image' : 'removed') : '') + '</li>'; });
      html += '</ul>';
    } else {
      html += '<p class="fc-dim">FileCraft moves the files back to their old names and folders. Empty folders can stay.</p><ul class="fc-rename-confirm">';
      opItems.slice().reverse().forEach((x) => { html += '<li>' + esc(x.newName) + ' → <strong>' + esc(x.oldName) + '</strong></li>'; });
      html += '</ul>';
    }
    const more = list.length - 1;
    html += '<p class="fc-dim">' + (more ? 'After this, ' + more + ' more undo step' + (more === 1 ? '' : 's') + ' stay in the log.' : 'The undo log will be empty after this.') + ' Undo needs edit access to the folder.</p>';
    const cfg = { title: 'Undo last change', sub: 'Folder "' + (op.dirName || '') + '"', html: html, msg: '', buttons: [{ label: 'Back to tag editor', act: () => { showTagEditor(); } }, { label: 'Yes, undo', primary: true, act: runTagUndo }], wide: true };
    te.undoCfg = cfg;
    state.dialog = cfg;
    openDialog(cfg);
  }
  async function runTagUndo() {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor;
    if (!Tw || !te || te.undo.busy) return;
    const list = await undoRead();
    const op = list[list.length - 1];
    if (!op) { te.message = 'Nothing to undo.'; showTagEditor(); return; }
    const dir = op.dirHandle;
    if (!dir) { te.message = 'The undo log has no folder handle for this change. Nothing changed.'; showTagEditor(); return; }
    te.undo.busy = true;
    const cfgBusy = { title: 'Undoing…', sub: 'Folder "' + (op.dirName || '') + '"', html: '<p>Undoing the last change…</p>', msg: '', buttons: [{ label: 'Undoing…' }], wide: true };
    te.undoCfg = cfgBusy; state.dialog = cfgBusy; openDialog(cfgBusy);
    let done = [], errors = [];
    let fatal = '';
    try {
      await window.FileCraftUndo.allow(op);
      const res = await undoHere(op.id);
      done = res.done; errors = res.errors;
    } catch (e) { fatal = (e && e.message) || String(e); }
    te.undo.busy = false;
    te.undo.count = (await undoRead()).length;
    const entry = state.entries.find((x) => x.id === te.entryId) || null;
    const node = te.node;
    node.loaded = false; node._albumItems = null; node._tagsDone = false; node._tagsBusy = false; node.error = '';
    try { await loadFolderNode(node); } catch (e) { /* shown on the next open */ }
    renderMain();
    const what = op.kind === 'save' ? 'tag save' : 'move';
    let msg = fatal ? 'Nothing was undone. ' + fatal : (done.length ? 'Undid the last ' + what + ' on ' + done.length + ' file' + (done.length === 1 ? '' : 's') + '.' + (errors.length ? ' ' + errors.length + ' not undone: ' + errors.join('; ') : '') : 'Nothing was undone. ' + errors.join('; '));
    const left = (node.files || []).filter((f) => f.file && ALBUM_EXTS.test(f.name));
    if (entry && left.length) { await openTagEditorDialog(entry, node); if (state.tagEditor && state.tagEditor !== te) { state.tagEditor.message = msg; syncTagEditorDialog(); } }
    else if (entry) { state.tagEditor = null; closeDialog(); toast(msg + ' Open the folder again to see its files.'); }
    else { showTagEditor(); te.message = msg; syncTagEditorDialog(); }
  }
  /* ---------- duplicates: same audio data, keep the best copy, move the rest to a Duplicates folder ---------- */
  async function audioHashKey(bytes) {
    if (window.crypto && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      let s = '';
      for (let i = 0; i < d.length; i++) s += d[i].toString(16).padStart(2, '0');
      return s;
    }
    let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
    for (let i = 0; i < bytes.length; i++) { h1 = Math.imul(h1 ^ bytes[i], 0x01000193) >>> 0; h2 = Math.imul(h2 + bytes[i], 0x85ebca6b) >>> 0; }
    return 'f' + h1.toString(16) + h2.toString(16);
  }
  async function openTagDups() {
    const te = state.tagEditor;
    if (!te || te.running) return;
    te.dups = { step: 'busy', groups: [], keep: {}, result: null, msg: '', skipped: 0, busy: false, moved: false, cfg: null };
    const d = te.dups;
    const Tw = window.FileCraftTagWrite;
    renderTagDups();
    const map = new Map();
    let skipped = 0;
    for (const it of te.files) {
      try {
        if (!Tw || !it.rec || !it.rec.file || typeof it.rec.file.arrayBuffer !== 'function') throw new Error('no file');
        const buf = new Uint8Array(await it.rec.file.arrayBuffer());
        const audio = Tw.audioBytesForHash(buf);
        const key = (await audioHashKey(audio)) + ':' + audio.length;
        const q = Tw.qualityOf(extOfName(it.name));
        if (!map.has(key)) map.set(key, []);
        map.get(key).push({ name: it.name, size: audio.length, quality: q, lossless: q === 'Lossless' });
      } catch (e) { skipped++; }
    }
    const groups = [];
    for (const g of map.values()) {
      if (g.length < 2) continue;
      /* Among equal copies keep the original: names like "x (copy)", "x - Copy" or "x (1)" sort after "x". */
      const marked = (n) => Number(/(?:[\s\-_(]copy\)?(?: ?\(\d+\))?| \(\d{1,2}\))(?=\.[^.]*$|$)/i.test(n));
      g.sort((a, b) => (Number(b.lossless) - Number(a.lossless)) || (b.size - a.size) || (marked(a.name) - marked(b.name)) || a.name.localeCompare(b.name));
      groups.push(g);
    }
    if (state.tagEditor !== te || te.dups !== d) return;
    d.groups = groups; d.keep = {}; d.skipped = skipped; d.busy = false; d.step = groups.length ? 'pick' : 'none';
    groups.forEach((g, gi) => { d.keep[gi] = 0; });
    renderTagDups();
  }
  function renderTagDups() {
    const te = state.tagEditor, d = te && te.dups;
    if (!d) return;
    let html = '', buttons = [];
    const sub = 'Folder "' + te.node.name + '"';
    if (d.step === 'busy') {
      html = '<p>Checking ' + te.files.length + ' audio file' + (te.files.length === 1 ? '' : 's') + ' for the same audio data…</p><p class="fc-dim">FileCraft hashes the audio bytes (tags are left out for MP3 and FLAC). Nothing is moved in this step.</p>';
      buttons = [{ label: 'Checking…' }];
    } else if (d.step === 'none') {
      html = '<p><strong>No duplicates found.</strong> Every audio file has different audio data.</p>' + (d.skipped ? '<p class="fc-dim">' + d.skipped + ' file' + (d.skipped === 1 ? '' : 's') + ' could not be read.</p>' : '');
      buttons = [{ label: 'Back to tag editor', primary: true, act: tagDupsClose }];
    } else if (d.step === 'pick') {
      const nMove = d.groups.reduce((n, g) => n + g.length - 1, 0);
      html = '<p><strong>' + d.groups.length + ' copy group' + (d.groups.length === 1 ? '' : 's') + ', ' + nMove + ' file' + (nMove === 1 ? '' : 's') + ' to move.</strong></p><p class="fc-dim">Files in one group have the same audio data. Pick the one to keep; the others move to the folder <b>Duplicates</b> in this folder. You can undo this move with Undo last in the tag editor.</p>';
      d.groups.forEach((g, gi) => {
        html += '<div class="fc-dup-group"><div class="fc-dim">Group ' + (gi + 1) + ' · ' + g.length + ' files · pick the one to keep:</div>';
        g.forEach((x, fi) => {
          html += '<label class="fc-dup-row"><input type="radio" name="fc-dup-g' + gi + '" data-dup-group="' + gi + '" data-dup-index="' + fi + '"' + (Number(d.keep[gi]) === fi ? ' checked' : '') + '><span>' + esc(x.name) + '</span><span class="fc-dim">' + esc(x.quality) + ' · ' + Hash.size(x.size) + ' audio</span></label>';
        });
        html += '</div>';
      });
      if (d.skipped) html += '<div class="fc-dim">' + d.skipped + ' file' + (d.skipped === 1 ? '' : 's') + ' could not be read and not checked.</div>';
      if (d.msg) html += '<div class="fc-rename-err">' + esc(d.msg) + '</div>';
      buttons = [{ label: 'Back to tag editor', act: tagDupsClose }, { label: 'Move ' + nMove + ' cop' + (nMove === 1 ? 'y' : 'ies') + ' to Duplicates', primary: true, act: runTagDups }];
    } else {
      const res = d.result || { done: [], errors: [] };
      html = '<p><strong>' + res.done.length + ' file' + (res.done.length === 1 ? '' : 's') + ' moved to the folder Duplicates</strong>' + (res.errors.length ? ', ' + res.errors.length + ' not moved.' : '.') + '</p>';
      if (res.done.length) { html += '<ul class="fc-rename-done">'; res.done.forEach((x) => { html += '<li>✓ ' + esc(x.oldName) + ' → <strong>' + esc(x.newName) + '</strong></li>'; }); html += '</ul>'; }
      if (res.errors.length) { html += '<ul class="fc-rename-err">'; res.errors.forEach((x) => { html += '<li>✗ ' + esc(x) + '</li>'; }); html += '</ul>'; }
      buttons = [{ label: 'Close', primary: true, act: tagDupsClose }];
    }
    const cfg = { title: d.step === 'done' ? 'Duplicates result' : 'Find duplicates', sub: sub, html: html, msg: '', buttons: buttons, wide: true };
    d.cfg = cfg; te.dupsCfg = cfg;
    state.dialog = cfg;
    openDialog(cfg);
  }
  async function runTagDups() {
    const Tw = window.FileCraftTagWrite, te = state.tagEditor, d = te && te.dups;
    if (!Tw || !te || !d || d.step !== 'pick' || d.busy) return;
    const dir = te.node.handle;
    if (!dir) { d.msg = 'This folder has no directory handle with edit access, so FileCraft cannot move the files. Nothing changed.'; renderTagDups(); return; }
    d.busy = true;
    const cfgBusy = { title: 'Moving copies', sub: 'Folder "' + te.node.name + '"', html: '<p>Moving the copies into the folder Duplicates…</p>', msg: '', buttons: [{ label: 'Moving…' }], wide: true };
    te.dupsCfg = cfgBusy; state.dialog = cfgBusy; openDialog(cfgBusy);
    const done = [], errors = [];
    const moves = [];
    d.groups.forEach((g, gi) => { const keep = Number(d.keep[gi]) || 0; g.forEach((x, fi) => { if (fi !== keep) moves.push({ oldName: x.name, newName: 'Duplicates/' + x.name }); }); });
    const run = await undoStart({ kind: 'move', source: 'tag', dirName: te.node.name, dirHandle: dir, label: 'Move copies to Duplicates' }, moves);
    for (const x of moves) {
      try { await Tw.moveFileInDir(dir, x.oldName, x.newName); done.push(x); }
      catch (e) { errors.push(x.oldName + ': ' + ((e && e.message) || String(e))); }
    }
    d.result = { done: done, errors: errors }; d.busy = false; d.step = 'done'; d.moved = done.length > 0;
    if (run) await run.end(done);
    if (done.length) {
      te.undo.count = (await undoRead()).length;
      te.node.loaded = false; te.node._albumItems = null; te.node._tagsDone = false; te.node._tagsBusy = false; te.node.error = '';
      try { await loadFolderNode(te.node); } catch (e) { /* shown on the next open */ }
      renderMain();
    }
    if (state.tagEditor === te) renderTagDups();
  }
  async function tagDupsClose() {
    const te = state.tagEditor;
    if (!te) { closeDialog(); return; }
    if (te.dups && te.dups.busy) return;
    const moved = !!(te.dups && te.dups.moved);
    te.dups = null;
    if (moved) {
      const entry = state.entries.find((x) => x.id === te.entryId) || null;
      const node = te.node;
      if (entry) { await openTagEditorDialog(entry, node); return; }
    }
    showTagEditor();
  }
  /* ---------- library check: albums first (artist, year, track order, cover), one style for artist names, genres with restraint ---------- */
  function libVariantKey(s) {
    return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s*[\(\[]\s*(?:feat\.?|ft\.?|featuring|with)\b[^\)\]]*[\)\]]\s*/g, ' ')
      .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/, '')
      .replace(/^the\s+/, '')
      .replace(/\s*&\s*/g, ' and ')
      .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, ' ')
      .trim();
  }
  async function readCoverFor(rec) {
    const Tw = window.FileCraftTagWrite;
    if (!rec) return null;
    if (rec._coverChecked) return rec._cover || null;
    rec._coverChecked = true; rec._cover = null;
    try {
      if (!rec.file || typeof rec.file.arrayBuffer !== 'function') return null;
      const buf = new Uint8Array(await rec.file.arrayBuffer());
      const r = Tw.readCover(buf);
      rec._cover = r.ok && r.cover ? { mime: r.cover.mime, width: r.cover.width, height: r.cover.height } : null;
    } catch (e) { rec._cover = null; }
    return rec._cover;
  }
  async function buildLibraryCheck(te) {
    const items = te.files.map((it) => ({ name: it.name, rec: it.rec, tags: teMerged(it) }));
    const albumIssues = [];
    const groups = new Map();
    const albums = [];
    for (const x of items) {
      const aa = String(x.tags.albumArtist || x.tags.artist || '').trim();
      const al = String(x.tags.album || '').trim();
      if (!al) { albumIssues.push({ album: '(no album name)', issue: x.name + ' has no album name' }); continue; }
      const key = aa.toLowerCase() + ' | ' + al.toLowerCase();
      if (!groups.has(key)) { const g = { aa: aa, al: al, files: [] }; groups.set(key, g); albums.push(g); }
      groups.get(key).files.push(x);
    }
    const checkCovers = te.files.length <= 80;
    for (const g of albums) {
      const add = (s) => albumIssues.push({ album: (g.aa ? g.aa + ' — ' : '') + g.al, issue: s });
      const aaTags = [], noAA = [];
      for (const f of g.files) { const v = String(f.tags.albumArtist || '').trim(); if (!v) noAA.push(f.name); else if (aaTags.indexOf(v) < 0) aaTags.push(v); }
      if (aaTags.length > 1) add('album artist differs: ' + aaTags.map((s) => '"' + s + '"').join(' / '));
      if (noAA.length) add(noAA.length + ' file' + (noAA.length === 1 ? '' : 's') + ' with no album artist' + (aaTags.length ? ' (use "' + aaTags[0] + '")' : ''));
      const years = [], noYear = [];
      for (const f of g.files) { const y = String(f.tags.year || '').trim(); if (!y) noYear.push(f.name); else if (years.indexOf(y) < 0) years.push(y); }
      if (years.length > 1) add('year differs: ' + years.join(' / '));
      if (noYear.length) add(noYear.length + ' file' + (noYear.length === 1 ? '' : 's') + ' with no year' + (years.length ? ' (use ' + years[0] + ')' : ''));
      const counts = new Map(), noTrack = [];
      for (const f of g.files) { const m = String(f.tags.track || '').match(/\d+/); if (!m) noTrack.push(f.name); else { const n = parseInt(m[0], 10); counts.set(n, (counts.get(n) || 0) + 1); } }
      if (noTrack.length) add(noTrack.length + ' file' + (noTrack.length === 1 ? '' : 's') + ' with no track number: ' + noTrack.slice(0, 4).join(', ') + (noTrack.length > 4 ? '…' : ''));
      const dupN = [...counts.entries()].filter((e) => e[1] > 1).map((e) => e[0]);
      if (dupN.length) add('track number used more than once: ' + dupN.sort((a, b) => a - b).join(', '));
      if (counts.size) {
        const max = Math.max(...counts.keys()); const miss = [];
        for (let n = 1; n <= max; n++) if (!counts.has(n)) miss.push(n);
        if (miss.length) add('track number missing: ' + miss.join(', '));
      }
      if (checkCovers) {
        const noCov = [];
        for (const f of g.files) { const c = await readCoverFor(f.rec); if (!c) noCov.push(f.name); }
        if (noCov.length) add(noCov.length + ' file' + (noCov.length === 1 ? '' : 's') + ' with no cover image' + (g.files.length > noCov.length ? ' (the album has ' + g.files.length + ' files)' : ''));
      }
    }
    const artMap = new Map();
    for (const x of items) {
      for (const field of ['artist', 'albumArtist']) {
        const v = String(x.tags[field] || '').trim(); if (!v) continue;
        const k = libVariantKey(v); if (!k) continue;
        if (!artMap.has(k)) artMap.set(k, new Map());
        const m = artMap.get(k); m.set(v, (m.get(v) || 0) + 1);
      }
    }
    const variants = [];
    for (const m of artMap.values()) if (m.size > 1) variants.push([...m.entries()].sort((a, b) => b[1] - a[1]).map((e) => '"' + e[0] + '" (' + e[1] + ')').join(' · '));
    const genreMap = new Map(); let noGenre = 0;
    for (const x of items) {
      const g = String(x.tags.genre || '').trim();
      if (!g) { noGenre++; continue; }
      for (const p of g.split(/\s*[;\/]\s*/).filter(Boolean)) genreMap.set(p, (genreMap.get(p) || 0) + 1);
    }
    const genres = [...genreMap.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return { albums: albums.length, albumIssues: albumIssues, variants: variants, genres: genres, noGenre: noGenre, files: items.length, checkCovers: checkCovers, coverNote: checkCovers ? '' : 'Cover check skipped: this folder has more than 80 audio files.' };
  }
  async function openTagCheck() {
    const te = state.tagEditor;
    if (!te || te.running) return;
    const d = { step: 'busy', res: null, cfg: null };
    te.check = d;
    const cfgBusy = { title: 'Library check', sub: 'Folder "' + te.node.name + '"', html: '<p>Checking albums, artist names and genres…</p>' + (te.files.length > 80 ? '' : '<p class="fc-dim">FileCraft also reads the cover image of each audio file. Nothing is changed.</p>'), msg: '', buttons: [{ label: 'Checking…' }], wide: true };
    d.cfg = cfgBusy; te.checkCfg = cfgBusy; state.dialog = cfgBusy; openDialog(cfgBusy);
    let res = null;
    try { res = await buildLibraryCheck(te); } catch (e) { res = { error: (e && e.message) || String(e) }; }
    if (state.tagEditor !== te || te.check !== d) return;
    d.res = res; d.step = 'done';
    renderTagCheck();
  }
  function renderTagCheck() {
    const te = state.tagEditor, d = te && te.check;
    if (!d) return;
    const r = d.res || {};
    let html = '';
    if (r.error) html = '<p class="fc-rename-err">The check did not run: ' + esc(r.error) + '</p>';
    else {
      const n = r.albumIssues.length + r.variants.length;
      html = '<p><strong>' + (n ? 'Found ' + n + ' point' + (n === 1 ? '' : 's') + ' to look at.' : 'No album or artist name problems found.') + '</strong> <span class="fc-dim">' + r.files + ' audio file' + (r.files === 1 ? '' : 's') + ', ' + r.albums + ' album' + (r.albums === 1 ? '' : 's') + '.</span></p>';
      html += '<div class="fc-check-sec"><h4>Albums first: album title, album artist, year, track order and cover</h4>';
      if (r.albumIssues.length) {
        html += '<ul class="fc-check-list">';
        r.albumIssues.slice(0, 60).forEach((x) => { html += '<li><b>' + esc(x.album) + '</b>: ' + esc(x.issue) + '</li>'; });
        html += '</ul>';
        if (r.albumIssues.length > 60) html += '<div class="fc-dim">… and ' + (r.albumIssues.length - 60) + ' more.</div>';
      } else html += '<div class="fc-dim">Each album has one album artist, one year, track numbers from 1 to the last track, and a cover image' + (r.checkCovers ? '' : ' (covers were not checked)') + '.</div>';
      if (r.coverNote) html += '<div class="fc-dim">' + esc(r.coverNote) + '</div>';
      html += '</div>';
      html += '<div class="fc-check-sec"><h4>One style for artist names</h4>';
      if (r.variants.length) {
        html += '<ul class="fc-check-list">';
        r.variants.slice(0, 30).forEach((v) => { html += '<li>' + esc(v) + '</li>'; });
        html += '</ul><div class="fc-dim">Pick one name for each group and change the other files with Functions or an Action. "The X", "X" and "X feat. Y" count as one group.</div>';
      } else html += '<div class="fc-dim">No artist name variants found.</div>';
      html += '</div>';
      html += '<div class="fc-check-sec"><h4>Genres in this folder</h4>';
      if (r.genres.length) {
        html += '<div class="fc-check-tags">' + r.genres.slice(0, 40).map((g) => '<span class="fc-pill' + (g[1] > 1 ? '' : ' dim') + '">' + esc(g[0]) + ' (' + g[1] + ')</span>').join(' ') + '</div>';
        if (r.genres.length > 5) html += '<div class="fc-dim">' + r.genres.length + ' genres are in use. A short list of 3 to 5 genres is easier to filter. Use Functions or an Action to join small variants.</div>';
      } else html += '<div class="fc-dim">No genre tags in this folder.</div>';
      if (r.noGenre) html += '<div class="fc-dim">' + r.noGenre + ' file' + (r.noGenre === 1 ? '' : 's') + ' with no genre.</div>';
      html += '</div>';
      html += '<div class="fc-dim">This check reads the tag cells as they are now, also unsaved edits. Nothing is changed. To check search and sorting, look at the folder tree, the album view and the track order after you save the tags.</div>';
    }
    const cfg = { title: 'Library check', sub: 'Folder "' + te.node.name + '"', html: html, msg: '', buttons: [{ label: 'Run the check again', act: openTagCheck }, { label: 'Back to tag editor', primary: true, act: tagCheckClose }], wide: true };
    d.cfg = cfg; te.checkCfg = cfg; state.dialog = cfg; openDialog(cfg);
  }
  function tagCheckClose() {
    const te = state.tagEditor;
    if (!te) { closeDialog(); return; }
    te.check = null; te.checkCfg = null;
    showTagEditor();
  }
  async function runAlbumFolderRenames() {
    const A = window.FileCraftAlbums, ctx = state.albumFolder;
    if (!A || !ctx || ctx.running) return;
    const node = ctx.node, entry = state.entries.find((x) => x.id === ctx.entryId) || null;
    let rows = albumRenameRows(ctx);
    if (!rows.length) { toast('No folder or file names would change in this folder.'); return; }
    if (!node.handle) {
      if (typeof window.showDirectoryPicker !== 'function') { toast('This browser cannot rename on disk. Use Chrome or Edge, drop the folder in FileCraft, and keep Allow when the browser asks for edit access. Nothing changed.'); return; }
      let handle = null;
      try { handle = await window.showDirectoryPicker({ id: 'filecraft-album-rename', mode: 'readwrite' }); }
      catch (e) { toast(e && e.name === 'AbortError' ? 'No folder picked. Nothing changed.' : 'Could not open the folder picker: ' + ((e && e.message) || String(e))); return; }
      if (!handle || handle.kind !== 'directory') { toast('Pick a folder, not a file. Nothing changed.'); return; }
      if (String(handle.name || '').toLowerCase() !== String(node.name || '').toLowerCase()) { toast('Pick the folder "' + node.name + '" again. You picked "' + (handle.name || '?') + '". Nothing changed.'); return; }
      node.handle = handle;
      node.loaded = false; node._albumItems = null; node.error = '';
      await loadFolderNode(node);
      ctx.items = [];
      albumFolderRebuild(ctx);
      albumFolderFillTags(ctx);
      rows = albumRenameRows(ctx);
      if (!rows.length) { toast('The folder "' + node.name + '" has no names to change. Nothing changed.'); closeDialog(); state.albumFolder = null; if (entry) await openAlbumFolderDialog(entry, node); return; }
    }
    state.albumRename = { entryId: ctx.entryId, node: node, baseKey: (ctx.cur && ctx.cur.key) || '', folderName: node.name, rows: rows, step: 'pick', result: null, cfg: null };
    state.albumFolder = null;
    renderAlbumRename();
  }

  /* ---------- History: remembered folders (handles) and viewed documents ---------- */
  function histState() {
    if (!state.history) state.history = { q: '', folders: [], views: [], filesOpen: '', cache: {}, results: null, busy: false, busyText: '', note: '', showAll: false, cfg: null };
    return state.history;
  }
  function histAvailable() { const cat = window.FileCraftBrowser; return Boolean(cat && typeof cat.histFolders === 'function'); }
  /* Remember a folder dropped in FileCraft: keep its handle and the list of documents, not copies of them. */
  function rememberDroppedFolder(entry, handle, files) {
    const cat = window.FileCraftBrowser, H = window.FileCraftHistory;
    if (!cat || typeof cat.histFolderSave !== 'function') return;
    (async () => {
      try {
        const list = (files || []).map((x) => ({ rel: x.rel, name: x.file ? x.file.name : '', size: x.file ? x.file.size || 0 : 0, mtimeMs: x.file ? x.file.lastModified || 0 : 0 })).filter((x) => x.rel);
        const dirs = H && H.dirsFromRels ? H.dirsFromRels(list.map((x) => x.rel)) : [];
        const rec = await cat.histFolderSave(handle, list, dirs);
        if (!rec) return;
        if (entry && entry.node) entry.node.histFolderId = rec.id;
        if (state.history && state.dialog === state.history.cfg) { await loadHistoryData(); syncHistoryDialog(); }
      } catch (e) { /* history is best effort */ }
    })();
  }
  /* Add the document now shown in the Explorer to the viewed list. A file from a remembered folder keeps its folder id and path. */
  function noteHistoryView(entry) {
    const cat = window.FileCraftBrowser;
    if (!cat || typeof cat.histViewPut !== 'function' || !entry || entry.type === 'folder') return;
    if (entry.hidden && !entry.viewSource && !entry.sourceFile) return;
    const vs = entry.viewSource || null;
    const fromFolder = Boolean(vs && vs.folderId && vs.rel);
    const key = fromFolder ? 'f:' + vs.folderId + ':' + vs.rel : 't:' + entry.name + ':' + (entry.size || 0) + ':' + (entry.mtime || 0);
    const now = Date.now();
    if (state.lastViewKey === key && now - (state.lastViewAt || 0) < 30000) return;
    state.lastViewKey = key; state.lastViewAt = now;
    const rec = {
      id: key, name: entry.name, size: entry.size || 0, mtimeMs: entry.mtime || 0, family: (entry.verdict && entry.verdict.family) || '',
      folderId: fromFolder ? vs.folderId : '', folderName: fromFolder ? (vs.folderName || '') : '', rel: fromFolder ? vs.rel : '', source: fromFolder ? 'folder' : 'temp',
    };
    Promise.resolve(cat.histViewPut(rec)).then((saved) => {
      const H = window.FileCraftHistory;
      if (!saved || !H) return;
      histState().views = H.mergeViews(histState().views, saved, 600);
    }).catch(() => {});
  }
  async function loadHistoryData() {
    const cat = window.FileCraftBrowser, hs = histState();
    if (!histAvailable()) { hs.folders = []; hs.views = []; return; }
    try { hs.folders = await cat.histFolders(); } catch (e) { hs.folders = []; }
    try { hs.views = await cat.histViews(); } catch (e) { hs.views = []; }
    const ids = new Set(hs.folders.map((f) => f.id));
    Object.keys(hs.cache).forEach((k) => { if (!ids.has(k)) delete hs.cache[k]; });
  }
  function histMarked(s) { return esc(String(s || '')).replace(/\u0001([\s\S]*?)\u0002/g, '<mark>$1</mark>'); }
  function historyResultsHTML(res) {
    const H = window.FileCraftHistory;
    const st = res.stats || {};
    const frows = res.folderRows || [];
    const fTot = Number(res.folderTotal) || 0, fileTot = Number(res.total) || 0, total = fTot + fileTot;
    const bit = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
    const shown = (res.rows || []).length + frows.length;
    let out = '<div class="fc-hist-results"><div class="fc-album-bar fc-album-foldbar"><span class="fc-dim">' + bit(total, 'result') + ' for "' + esc(res.q) + '"' + (total ? ' (' + [fTot ? bit(fTot, 'folder') : '', fileTot ? bit(fileTot, 'file') : ''].filter(Boolean).join(', ') + ')' : '') + (shown < total ? ' (first ' + shown + ')' : '') +
      ' · ' + (st.folders || 0) + ' folder' + (st.folders === 1 ? '' : 's') + ' read, ' + (st.scanned || 0) + ' file' + (st.scanned === 1 ? '' : 's') + ' checked, ' + (st.textFiles || 0) + ' with text' + (st.truncated ? ' · some folders were cut short (Read folders again for more)' : '') + '</span></div>';
    if (res.noAccess && res.noAccess.length) {
      out += '<div class="fc-album-err">Content not searched in: ';
      res.noAccess.forEach((n, i) => { out += (i ? ', ' : '') + esc(n.name) + ' <button class="btn sm" type="button" data-action="history-folder-allow" data-id="' + esc(n.id) + '">Allow access</button>'; });
      out += '. Names from these folders still match.</div>';
    }
    if (res.errors && res.errors.length) out += '<div class="fc-album-err">' + res.errors.map(esc).join('<br>') + '</div>';
    if (!res.rows.length && !frows.length) out += '<p class="fc-dim">No name or content match in the remembered folders. Try other words, or press Read folders again.</p>';
    /* Build 113: folder hits show the items in the folder and its tree; file hits show the counts of the folder that holds them. */
    frows.forEach((r) => {
      const cnt = Counts && r.counts ? Counts.describe(r.counts) : '';
      out += '<div class="fc-hist-hit fc-hist-folderhit"><div class="fc-hist-hit-head"><span class="fc-chip sm" style="--k:#8a6d1f">DIR</span><b>' + esc(r.name) + '</b> <span class="fc-dim">' + esc((r.folderName || 'Folder') + (r.rel ? ' / ' + r.rel : '')) + (cnt ? ' · <span class="fc-hist-cnt" title="Items in this folder and in its tree">' + esc(cnt) + '</span>' : '') + '</span></div>' +
        '<div class="fc-album-item-act"><button class="btn sm" type="button" data-action="history-folder-open" data-id="' + esc(r.folderId) + '" title="Ask the browser for read access and open this folder in the Explorer">Open folder</button></div></div>';
    });
    if (frows.length && !(res.rows || []).length) out += '<p class="fc-dim">No file name or content match. Folders are above.</p>';
    res.rows.forEach((r) => {
      const where = (r.folderName || 'Folder') + (r.rel ? ' / ' + r.rel : '');
      const fc = r.folderCounts && Counts ? Counts.short(r.folderCounts) : '';
      /* Build 114: a non-text file in an allowed folder is a name hit; say so (PDF, Office, pictures, audio). */
      const nameOnlyNote = r.noAccess ? ' · name only, content needs access' : (r.nameOnly && !r.inText ? ' · name only' : '');
      out += '<div class="fc-hist-hit"><div class="fc-hist-hit-head"><span class="fc-chip sm" style="--k:#57534e">' + (r.inText ? 'TEXT' : 'NAME') + '</span><b>' + esc(r.name || r.rel) + '</b> <span class="fc-dim">' + esc(where) + ' · ' + esc(Hash.size(r.size || 0)) + (fc ? ' · <span class="fc-hist-cnt" title="Items in the folder that holds this file and in its tree">' + esc(fc) + '</span>' : '') + nameOnlyNote + '</span></div>';
      if (r.snippet) out += '<div class="fc-hist-snip">' + histMarked(r.snippet) + '</div>';
      out += '<div class="fc-album-item-act"><button class="btn sm" type="button" data-action="history-hit-open" data-id="' + esc(r.folderId) + '" data-rel="' + esc(r.rel) + '" data-name="' + esc(r.name || '') + '">Open</button>' +
        (r.noAccess ? '<button class="btn sm" type="button" data-action="history-folder-allow" data-id="' + esc(r.folderId) + '">Allow access</button>' : '') + '</div></div>';
    });
    out += '</div>';
    return out;
  }
  function historyHTML() {
    const H = window.FileCraftHistory, hs = histState();
    let out = '<div class="fc-album-bar fc-hist-bar"><input id="fc-hist-q" type="search" autocomplete="off" spellcheck="false" placeholder="Search names and content in remembered folders" value="' + esc(hs.q) + '" aria-label="Search names and content in remembered folders"><button class="btn sm primary" type="button" data-action="history-search"' + (hs.busy ? ' disabled' : '') + '>' + (hs.busy ? 'Searching…' : 'Search') + '</button><button class="btn sm" type="button" data-action="history-rescan"' + (hs.busy || !hs.folders.length ? ' disabled' : '') + ' title="Read the remembered folders again from disk, then search">Read folders again</button></div>';
    if (hs.busy) out += '<p class="fc-dim" id="fc-hist-busy">' + esc(hs.busyText || 'Reading remembered folders…') + '</p>';
    if (hs.note) out += '<div class="fc-album-err">' + esc(hs.note) + '</div>';
    if (hs.results) out += historyResultsHTML(hs.results);
    out += '<h4>Remembered folders (' + hs.folders.length + ')</h4>';
    if (!hs.folders.length) out += '<p class="fc-dim">No folder remembered yet. Drag a folder into FileCraft: FileCraft keeps the folder permission and the list of documents in it, not copies of the documents. Open a document from it to see it here.</p>';
    hs.folders.forEach((f) => {
      const open = hs.filesOpen === f.id;
      const scan = hs.cache[f.id] || null;
      const need = Boolean(scan && scan.needAccess);
      out += '<div class="fc-hist-folder"><div class="fc-hist-row"><div class="fc-hist-main"><b>' + esc(f.name) + '</b> <span class="fc-dim">' + (f.fileCount || 0).toLocaleString('en-US') + ' file' + (f.fileCount === 1 ? '' : 's') + ' · remembered ' + esc(H.when(f.addedAt)) + (f.lastUsedAt && f.lastUsedAt !== f.addedAt ? ' · last read ' + esc(H.when(f.lastUsedAt)) : '') + (need ? ' · <span class="fc-hist-need">needs access again</span>' : '') + '</span></div><div class="fc-album-item-act">' +
        '<button class="btn sm" type="button" data-action="history-folder-files" data-id="' + esc(f.id) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' + (open ? 'Hide documents' : 'Show documents') + '</button>' +
        '<button class="btn sm" type="button" data-action="history-folder-open" data-id="' + esc(f.id) + '" title="Ask the browser for read access and open this folder in the Explorer. Files stay on disk and are read when opened.">Open folder</button>' +
        (need ? '<button class="btn sm primary" type="button" data-action="history-folder-allow" data-id="' + esc(f.id) + '" title="Allow read access to this folder again">Allow access</button>' : '') +
        '<button class="btn sm" type="button" data-action="history-folder-remove" data-id="' + esc(f.id) + '" title="Forget this folder. The folder and its files on disk are not changed.">Forget</button></div></div>';
      if (open) {
        const files = f.files || [], limit = 400;
        out += '<div class="fc-hist-files">';
        if (!files.length) out += '<p class="fc-dim">No documents in the list for this folder.</p>';
        files.slice(0, limit).forEach((x) => {
          const nm = x.name || String(x.rel || '').split('/').pop();
          out += '<div class="fc-hist-file"><span class="fc-hist-path" title="' + esc(x.rel) + '">' + esc(x.rel) + '</span><span class="fc-dim">' + esc(Hash.size(x.size || 0)) + '</span><button class="btn sm" type="button" data-action="history-hit-open" data-id="' + esc(f.id) + '" data-rel="' + esc(x.rel) + '" data-name="' + esc(nm) + '" title="Ask the browser for read access and open this file from the folder on disk">Open</button></div>';
        });
        if (files.length > limit) out += '<p class="fc-dim">' + (files.length - limit).toLocaleString('en-US') + ' more files are in this folder. Search by name to find them.</p>';
        out += '</div>';
      }
      out += '</div>';
    });
    out += '<h4>Viewed documents (' + hs.views.length + ')</h4>';
    if (!hs.views.length) out += '<p class="fc-dim">No document viewed yet. Open a file in the Explorer: it shows up here with its folder, and you can open it again from the folder on disk.</p>';
    const views = hs.showAll ? hs.views : hs.views.slice(0, 40);
    if (views.length) out += '<div class="fc-hist-views">';
    views.forEach((v) => {
      const where = v.folderId && v.rel ? '<span class="fc-hist-where">' + esc((v.folderName || 'Folder') + ' / ' + v.rel) + '</span>' : '<span class="fc-dim">Added file (not in a remembered folder)</span>';
      out += '<div class="fc-hist-file fc-hist-view"><span class="fc-chip sm" style="--k:#57534e">' + esc(String(v.family || 'FILE').slice(0, 6).toUpperCase()) + '</span><span class="fc-hist-name">' + esc(v.name) + '</span>' + where + '<span class="fc-dim">viewed ' + esc(H.when(v.lastViewedAt)) + ((v.count || 1) > 1 ? ' · ' + v.count + ' times' : '') + '</span><span class="fc-hist-act"><button class="btn sm" type="button" data-action="history-view-open" data-id="' + esc(v.id) + '" title="' + (v.folderId && v.rel ? 'Open this document again from its folder on disk' : 'Open this file again from Temp (this browser)') + '">Open</button><button class="btn sm" type="button" data-action="history-view-remove" data-id="' + esc(v.id) + '" title="Remove this document from the list. The file is not changed.">Remove</button></span></div>';
    });
    if (views.length) out += '</div>';
    if (hs.views.length > 40 && !hs.showAll) out += '<p><button class="btn sm" type="button" data-action="history-show-all">Show all ' + hs.views.length + ' viewed documents</button> <button class="btn sm" type="button" data-action="history-views-clear" title="Empty the list of viewed documents. The files and remembered folders stay.">Clear viewed list</button></p>';
    else if (hs.views.length) out += '<p><button class="btn sm" type="button" data-action="history-views-clear" title="Empty the list of viewed documents. The files and remembered folders stay.">Clear viewed list</button></p>';
    out += '<p class="fc-dim fc-hist-note">FileCraft keeps this list and the folder permissions in this browser (IndexedDB). A remembered folder keeps the list of its documents, not copies. Content search reads text files up to 2 MB again from the folder on disk; other types (PDF, Office, pictures) are found by name only. Open, Open folder and Allow access ask the browser to allow access again.</p>';
    return out;
  }
  function syncHistoryDialog() {
    const hs = state.history;
    if (!hs || !hs.cfg || state.dialog !== hs.cfg) return;
    const body = $('fc-dialog-body');
    if (body) body.innerHTML = historyHTML();
  }
  function setHistoryBusyText() { const hs = state.history; const el = $('fc-hist-busy'); if (hs && el) el.textContent = hs.busyText || 'Reading remembered folders…'; }
  async function openHistoryDialog() {
    const hs = histState();
    hs.q = ''; hs.results = null; hs.note = ''; hs.showAll = false; hs.busy = false; hs.cfg = null; hs.filesOpen = '';
    if (!histAvailable()) { toast('Document history is not available in this browser.'); return; }
    await loadHistoryData();
    const cfg = { title: 'History', sub: 'Remembered folders and the documents you viewed. Documents are read again from their folder on disk; FileCraft does not keep copies of them.', html: '', msg: '', buttons: [{ label: 'Close' }], wide: true };
    hs.cfg = cfg;
    cfg.html = historyHTML();
    openDialog(cfg);
  }
  async function runHistorySearch(force) {
    const cat = window.FileCraftBrowser, H = window.FileCraftHistory, hs = histState();
    if (!cat || !H || hs.busy || !histAvailable()) return;
    const qEl = $('fc-hist-q');
    if (qEl) hs.q = qEl.value;
    const q = String(hs.q || '').trim();
    if (!q) { toast('Type words to search in names and content.'); return; }
    hs.busy = true; hs.busyText = 'Reading remembered folders…'; hs.results = null; hs.note = ''; hs.showAll = false;
    syncHistoryDialog();
    const docs = [], noAccess = [], errors = [], lists = new Map();
    const stats = { folders: 0, scanned: 0, textFiles: 0, skipped: 0, truncated: 0 };
    const keepList = (f, files, dirs) => {
      const fl = Array.isArray(files) ? files : [];
      const dd = Array.from(new Set([].concat(Array.isArray(dirs) ? dirs : [], H.dirsFromRels(fl.map((x) => (typeof x === 'string' ? x : (x && x.rel) || ''))))));
      lists.set(f.id, { files: fl, dirs: dd });
    };
    for (const f of hs.folders) {
      let scan = force ? null : hs.cache[f.id];
      if (!scan) {
        hs.busyText = 'Reading "' + f.name + '"…';
        setHistoryBusyText();
        const prog = (p) => { hs.busyText = 'Reading "' + f.name + '": ' + p.done + ' of ' + p.total + ' files…'; setHistoryBusyText(); };
        try { scan = await cat.histFolderScan(f.id, { maxFiles: 500, maxBytes: 32 * 1024 * 1024, maxFileBytes: 2 * 1024 * 1024 }, prog); }
        catch (e) { scan = { id: f.id, name: f.name, error: (e && e.message) || String(e), docs: [], scanned: 0, textFiles: 0, skipped: 0 }; }
        hs.cache[f.id] = scan;
      }
      if (scan.needAccess) { noAccess.push({ id: f.id, name: f.name, state: scan.state }); keepList(f, f.files, f.dirs); continue; }
      if (scan.error) { errors.push(f.name + ': ' + scan.error); keepList(f, scan.files && scan.files.length ? scan.files : f.files, scan.dirs && scan.dirs.length ? scan.dirs : f.dirs); continue; }
      stats.folders++; stats.scanned += scan.scanned || 0; stats.textFiles += scan.textFiles || 0; stats.skipped += scan.skipped || 0;
      if (scan.truncated || (scan.total && scan.total > (scan.scanned || 0))) stats.truncated++;
      (scan.docs || []).forEach((d) => docs.push(d));
      keepList(f, scan.files && scan.files.length ? scan.files : f.files, scan.dirs && scan.dirs.length ? scan.dirs : f.dirs);
    }
    /* Folders without access: names come from the saved list (no content). */
    hs.folders.forEach((f) => {
      if (!noAccess.some((n) => n.id === f.id)) return;
      (f.files || []).forEach((x) => docs.push({ key: 'idx:' + f.id + ':' + x.rel, folderId: f.id, folderName: f.name, rel: x.rel, name: x.name || String(x.rel).split('/').pop(), size: x.size || 0, mtimeMs: x.mtimeMs || 0, text: '', noAccess: true }));
    });
    const res = H.searchDocs(docs, q, { limit: 60 });
    /* Build 113: counts for folder hits and for the folder that holds each file hit. */
    const dirOf = (rel) => { const s = H.normRel(rel); const i = s.lastIndexOf('/'); return i < 0 ? '' : s.slice(0, i); };
    const rows = res.rows.map((r) => { const L = lists.get(r.folderId); return L ? Object.assign({}, r, { folderCounts: H.dirCounts(L.files, L.dirs, dirOf(r.rel)) }) : r; });
    const fInput = [];
    for (const f of hs.folders) {
      const L = lists.get(f.id);
      if (!L) continue;
      fInput.push({ folderId: f.id, folderName: f.name, rel: '', name: f.name });
      for (const rel of L.dirs) fInput.push({ folderId: f.id, folderName: f.name, rel: rel, name: String(rel).split('/').pop() });
    }
    const fh = H.folderHits(fInput, q, { limit: 20 });
    const folderRows = fh.rows.map((r) => { const L = lists.get(r.folderId); return { folderId: r.folderId, folderName: r.folderName, rel: r.rel, name: r.name, counts: L ? H.dirCounts(L.files, L.dirs, r.rel) : null }; });
    hs.results = { q: q, rows: rows, total: res.total, folderRows: folderRows, folderTotal: fh.total, tookMs: res.tookMs, noAccess: noAccess, errors: errors, stats: stats };
    hs.busy = false; hs.busyText = '';
    await loadHistoryData();
    if (state.dialog === hs.cfg) syncHistoryDialog();
    const allHits = res.total + fh.total;
    toast(allHits ? allHits + ' result' + (allHits === 1 ? '' : 's') + ' for "' + q + '".' : 'No name or content match for "' + q + '".');
  }
  async function allowHistoryFolder(id) {
    const cat = window.FileCraftBrowser, hs = histState();
    const r = await cat.histFolderPerm(id, 'read', true);
    if (!r || !r.ok) { toast(r && r.state === 'denied' ? 'The browser did not allow access to this folder. Nothing changed.' : 'Could not get access to this folder again.'); return; }
    delete hs.cache[id];
    await loadHistoryData();
    if (hs.results && hs.results.q) { hs.results = null; await runHistorySearch(false); }
    else { syncHistoryDialog(); toast('Access allowed. Search this folder now.'); }
  }
  async function openHistoryFolder(id) {
    const cat = window.FileCraftBrowser, hs = histState();
    const meta = (hs.folders || []).find((f) => f.id === id);
    if (!cat || typeof cat.histFolderHandle !== 'function') return;
    const handle = await cat.histFolderHandle(id, true);
    if (!handle) { toast('Allow access to the folder' + (meta ? ' "' + meta.name + '"' : '') + ' again. Nothing opened.'); return; }
    const existing = state.entries.find((e) => e && e.type === 'folder' && e.node && e.node.histFolderId === id);
    if (state.dialog === hs.cfg) closeDialog();
    if (document.body.classList.contains('lib-mode')) leaveLibrary();
    if (existing) { state.home = false; state.active = existing.id; state.expanded.add(keyFolder(existing.id, '')); render(); toast('Showing the folder "' + existing.name + '" in the Explorer.'); return; }
    const name = handle.name || (meta && meta.name) || 'Folder';
    const node = makeFolderNode(name, '', name, null, null, 0);
    node.handle = handle; node.histFolderId = id;
    const entry = { id: ++state.seq, type: 'folder', name: name, node, openPath: '', file: null, size: 0, mtime: Date.now(), verdict: null, hashes: null, facts: [], zip: null, zipError: null, error: null, docPromise: null, tempSkip: true, fullPath: '' };
    state.entries.push(entry);
    state.home = false; state.active = entry.id; state.expanded.add(keyFolder(entry.id, ''));
    toast('Opening the folder "' + name + '" from disk. Files are read from the folder when you open them.');
    render();
    await loadFolderNode(node);
    render();
    loadHistoryData();
  }
  async function openHistoryFile(folderId, rel, name) {
    const cat = window.FileCraftBrowser, hs = histState();
    if (!cat || typeof cat.histFolderFile !== 'function') return;
    const meta = (hs.folders || []).find((f) => f.id === folderId);
    if (state.dialog === hs.cfg) closeDialog();
    if (document.body.classList.contains('lib-mode')) leaveLibrary();
    toast('Reading "' + (name || String(rel).split('/').pop()) + '" from the folder on disk…');
    let file = null;
    try { file = await cat.histFolderFile(folderId, rel); }
    catch (e) { toast((e && e.message) || 'Could not read this file from its folder.'); return; }
    if (!file) { toast('Could not read this file from its folder.'); return; }
    const entry = await analyzeFile(file, rel);
    entry.viewSource = { folderId: folderId, rel: rel, folderName: (meta && meta.name) || '' };
    entry.hidden = true;
    state.entries = state.entries.filter((e) => !(e && e.hidden && e.viewSource && e.viewSource.folderId === folderId && e.viewSource.rel === rel));
    state.entries.push(entry);
    state.home = false; state.active = entry.id; state.tab = defaultTabFor(entry);
    render();
  }
  async function openHistoryView(id) {
    const cat = window.FileCraftBrowser, hs = histState();
    const v = (hs.views || []).find((x) => String(x.id) === String(id));
    if (!v) return;
    if (v.folderId && v.rel) { await openHistoryFile(v.folderId, v.rel, v.name); return; }
    const e = state.entries.find((x) => x && x.type !== 'folder' && !x.hidden && x.name === v.name && Number(x.size || 0) === Number(v.size || 0));
    if (!e) { toast('This file was added without a folder, so FileCraft cannot read it again. Drop its folder in FileCraft to view it from the original location.'); return; }
    if (state.dialog === hs.cfg) closeDialog();
    if (document.body.classList.contains('lib-mode')) leaveLibrary();
    state.home = false; state.active = e.id; state.tab = defaultTabFor(e);
    render();
  }
  async function removeHistoryView(id) {
    const cat = window.FileCraftBrowser, hs = histState();
    if (!cat) return;
    await cat.histViewRemove(id);
    hs.views = (hs.views || []).filter((x) => String(x.id) !== String(id));
    syncHistoryDialog();
  }
  async function clearHistoryViews() {
    const cat = window.FileCraftBrowser, hs = histState();
    if (!cat) return;
    await cat.histViewsClear();
    hs.views = [];
    syncHistoryDialog();
    toast('Viewed documents list cleared. Remembered folders stay.');
  }
  async function removeHistoryFolder(id) {
    const cat = window.FileCraftBrowser, hs = histState();
    if (!cat) return;
    const f = (hs.folders || []).find((x) => x.id === id);
    await cat.histFolderRemove(id);
    delete hs.cache[id];
    if (hs.filesOpen === id) hs.filesOpen = '';
    if (hs.results) {
      hs.results.rows = (hs.results.rows || []).filter((r) => r.folderId !== id);
      hs.results.noAccess = (hs.results.noAccess || []).filter((n) => n.id !== id);
    }
    await loadHistoryData();
    syncHistoryDialog();
    toast('Forgot the folder' + (f ? ' "' + f.name + '"' : '') + '. The folder on disk is not changed.');
  }
  function toggleHistoryFolderFiles(id) {
    const hs = histState();
    hs.filesOpen = hs.filesOpen === id ? '' : id;
    syncHistoryDialog();
  }

  function overviewHTML(entry) {
    const v = entry.verdict, h = entry.hashes || {};
    const ent = Hash.entropy(entry.bytes || entry.head || EMPTY_BYTES);
    const headLen = (entry.head || EMPTY_BYTES).length;
    const nameCheck = nameCheckText(v);
    let out = '<section class="fc-card"><h3>Identity</h3><dl class="fc-facts">';
    const nmBase = baseFileName(entry.name);
    const enHtml = englishNameHTML(entry);
    out += dlRow('File name', esc(nmBase));
    if (enHtml) out += dlRow('English name', enHtml);
    const fullNow = fullPathOf(entry);
    out += dlRow('Full path', '<span class="fc-fullpath">' + esc(fullNow) + '</span>' + copyBtn(fullNow) +
      (entry.fullPath ? '' : ' <button class="fc-mini" type="button" data-action="base-path" title="The browser does not tell FileCraft the folder of files you add by name. Set the folder path here, for example \\\\fileserver\\folder\\folder.">' + (baseFolderPath() ? 'Change folder…' : 'Set folder…') + '</button>'));
    out += dlRow('Size', Hash.size(entry.size) + ' <span class="fc-dim">(' + entry.size.toLocaleString('en-US') + ' bytes)</span>');
    out += dlRow('Detected type', '<strong>' + esc(v.family) + '</strong>');
    out += dlRow('MIME type', '<code>' + esc(v.mime) + '</code>');
    out += dlRow('Kind', esc((Identify.KINDS[v.kind] || Identify.KINDS.other).label));
    out += dlRow('Extension in name', v.nameExt ? '.' + esc(v.nameExt) : '<span class="fc-dim">none</span>');
    out += dlRow('Name check', '<span class="fc-check ' + (v.nameMatches === true ? 'ok' : v.nameMatches === false ? 'bad' : 'dim') + '">' + nameCheck + '</span>');
    out += dlRow('Evidence', esc(v.evidence));
    out += dlRow('Modified', esc(fmtDate(entry.mtime)));
    out += dlRow('Entropy', ent.toFixed(2) + ' bits per byte <span class="fc-dim">— ' + esc(entNote(ent)) + (entry.big ? ' · first ' + Hash.size(headLen) + ' only' : '') + '</span>');
    out += dlRow(entry.big ? 'First bytes (of the first ' + Hash.size(headLen) + ')' : 'First bytes', '<code class="fc-wrap">' + esc(firstHex(entry.bytes || entry.head || EMPTY_BYTES, 24)) + '</code>');
    out += '</dl></section>';

    out += albumCardHTML(entry);

    out += '<section class="fc-card"><h3>Checksums</h3><dl class="fc-facts">';
    if (h.error) out += dlRow('Note', esc(h.error));
    const noHash = entry.big ? 'not calculated' : '…';
    out += dlRow('SHA-256', '<code class="fc-hash" data-hash="sha256">' + esc(h.sha256 || noHash) + '</code>' + (h.sha256 ? copyBtn(h.sha256) : ''));
    out += dlRow('SHA-1', '<code class="fc-hash" data-hash="sha1">' + esc(h.sha1 || noHash) + '</code>' + (h.sha1 ? copyBtn(h.sha1) : ''));
    out += dlRow('MD5', '<code class="fc-hash" data-hash="md5">' + esc(h.md5 || noHash) + '</code>' + (h.md5 ? copyBtn(h.md5) : ''));
    out += dlRow('CRC32', '<code class="fc-hash" data-hash="crc32">' + esc(h.crc32 || noHash) + '</code>' + (h.crc32 ? copyBtn(h.crc32) : ''));
    if (entry.big) out += dlRow('Note', 'This file is larger than ' + Hash.size(BIG_FILE_BYTES) + '. FileCraft reads only its first ' + Hash.size(headLen) + ', so CRC32, MD5 and SHA-1 are not calculated' + (h.sha256 ? '. The SHA-256 comes from the local server scan.' : ', and SHA-256 is not calculated either.'));
    out += '</dl></section>';

    if (entry.facts && entry.facts.length) {
      out += '<section class="fc-card"><h3>Type facts</h3><dl class="fc-facts">';
      for (const [k, val] of entry.facts) out += dlRow(k, esc(val));
      out += '</dl></section>';
    }
    out += '<p class="fc-note">Everything here was read on this computer. No file leaves the browser.</p>';
    return out;
  }

  /* ---------- hex + strings ---------- */
  const HEX_PER = 1024;
  function hexPageHTML(entry) {
    const b = entry.bytes || entry.head || EMPTY_BYTES, len = b.length;
    const pages = Math.max(1, Math.ceil(len / HEX_PER));
    let off = entry.hexOff || 0;
    if (off > (pages - 1) * HEX_PER) off = (pages - 1) * HEX_PER;
    if (off < 0) off = 0;
    entry.hexOff = off;
    const end = Math.min(len, off + HEX_PER);
    let rows = '';
    for (let i = off; i < end; i += 16) {
      let hx = '', asc = '';
      for (let j = 0; j < 16; j++) {
        if (i + j < end) {
          const c = b[i + j];
          hx += (c < 16 ? '0' : '') + c.toString(16) + ' ';
          asc += (c >= 32 && c < 127) ? (c === 38 ? '&amp;' : c === 60 ? '&lt;' : c === 62 ? '&gt;' : String.fromCharCode(c)) : '·';
        } else { hx += '   '; asc += ' '; }
        if (j === 7) hx += ' ';
      }
      rows += ('00000000' + i.toString(16).toUpperCase()).slice(-8) + '  ' + hx + ' <span class="fc-asc">|' + asc + '|</span>\n';
    }
    const page = Math.floor(off / HEX_PER) + 1;
    let out = '<div class="fc-hexbar">' +
      '<button class="btn sm" data-action="hex-first"' + (page <= 1 ? ' disabled' : '') + '>⏮ First</button>' +
      '<button class="btn sm" data-action="hex-prev"' + (page <= 1 ? ' disabled' : '') + '>◀ Back</button>' +
      '<span class="fc-hexpage">Page ' + page + ' of ' + pages + '</span>' +
      '<button class="btn sm" data-action="hex-next"' + (page >= pages ? ' disabled' : '') + '>Next ▶</button>' +
      '<button class="btn sm" data-action="hex-last"' + (page >= pages ? ' disabled' : '') + '>Last ⏭</button>' +
      '<label class="fc-hexgo">Go to offset <input type="number" id="fc-hex-input" min="0" max="' + Math.max(0, len - 1) + '" step="16" value="' + off + '"> <button class="btn sm" data-action="hex-go">Go</button></label>' +
      '<span class="fc-dim">byte ' + off.toLocaleString('en-US') + '–' + Math.max(off, end - 1).toLocaleString('en-US') + ' of ' + len.toLocaleString('en-US') + '</span>' +
      '</div>';
    out += '<pre class="fc-hex">' + rows + '</pre>';
    const strs = Hash.strings(b, { limit: 160 });
    const scan = Math.min(len, 2 * 1024 * 1024);
    out += '<details class="fc-card fc-strings"><summary>Readable text (strings) — ' + strs.length + ' found in the first ' + Hash.size(scan) + '</summary>';
    if (strs.length) out += '<pre class="fc-strlist">' + strs.map((s) => ('00000000' + s.offset.toString(16).toUpperCase()).slice(-8) + '  ' + esc(s.text)).join('\n') + '</pre>';
    else out += '<p class="fc-dim">No runs of 4 or more readable characters in the first ' + Hash.size(scan) + '.</p>';
    out += '</details>';
    return out;
  }
  function hexHTML(entry) {
    if (entry.error) return '<div class="fc-card fc-msg bad">This file could not be read: ' + esc(entry.error) + '</div>';
    const note = entry.big
      ? '<p class="fc-note">This file is larger than ' + Hash.size(BIG_FILE_BYTES) + ', so FileCraft reads only its first ' + Hash.size((entry.head || EMPTY_BYTES).length) + '. Hex and strings below cover that first part only.</p>'
      : '<p class="fc-note">Hex shows the raw bytes: offset, 16 bytes in hex, then the same bytes as characters (· means not printable).</p>';
    return hexPageHTML(entry) + note;
  }

  /* ---------- convert list ---------- */
  const READER_KIND = {};
  ['docx', 'docm', 'dotx', 'dotm', 'odt', 'ott', 'fodt', 'sxw', 'rtf', 'doc', 'dot', 'wps', 'wpd', 'wri', 'abw', 'fb2', 'mht', 'mhtml', 'eml', 'vcf', 'ics', 'epub'].forEach((e) => { READER_KIND[e] = 'doc'; });
  ['xlsx', 'xlsm', 'xltx', 'xltm', 'ods', 'ots', 'fods', 'sxc', 'xls', 'xlt', 'wks', 'xlr', 'wk1', 'wk3', 'wk4', '123', 'slk', 'sylk', 'dif'].forEach((e) => { READER_KIND[e] = 'sheet'; });
  ['pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'potm', 'odp', 'otp', 'fodp', 'sxi', 'ppt', 'pps', 'pot'].forEach((e) => { READER_KIND[e] = 'slides'; });
  READER_KIND.cbz = 'comic';
  const IMG_DECODABLE = ['png', 'jpg', 'gif', 'webp', 'bmp', 'ico', 'svg', 'avif'];
  const BROWSER_IMAGE = ['png', 'jpg', 'gif', 'webp', 'bmp', 'ico', 'svg', 'avif', 'jxl'];

  const MIDI_EXT = /^(mid|midi|rmi|rmid)$/i;
  function isMidiEntry(entry) {
    if (!entry || !entry.bytes) return false;
    const v = entry.verdict || {};
    if (MIDI_EXT.test(v.ext || '')) return true;
    const b = entry.bytes;
    return (b.length >= 4 && b[0] === 0x4d && b[1] === 0x54 && b[2] === 0x68 && b[3] === 0x64) ||
      (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x52 && b[9] === 0x4d && b[10] === 0x49 && b[11] === 0x44);
  }
  function viewerKind(entry) {
    const v = entry.verdict;
    if (entry.big) return ((v.kind === 'audio' && !MIDI_EXT.test(v.ext || '')) || v.kind === 'video') && (entry.file || entry.remoteUrl) ? 'media' : 'none';
    if (v.kind === 'image' && !((v.ext === 'kra' || v.ext === 'ora') && entry.zip)) return 'image';
    if (v.ext === 'pdf') return 'pdf';
    if (isMidiEntry(entry)) return 'midi';
    if (v.kind === 'audio' || v.kind === 'video') return 'media';
    if (v.kind === 'font') return 'font';
    if (READER_KIND[v.ext]) return 'reader';
    if (Zip.isZip(entry.bytes)) return entry.zip ? 'zip' : 'none';
    if (v.kind === 'archive') return 'archive';
    if (v.kind === 'text' || v.kind === 'code' || v.kind === 'mail') return 'text';
    return 'none';
  }
  function isTabularText(entry) {
    const v = entry.verdict;
    if (v.kind !== 'text' && v.kind !== 'code') return false;
    if (['csv', 'tsv'].includes(v.ext)) return true;
    if (v.ext === 'html' || v.ext === 'md' || v.ext === 'json') return false;
    const d = decodeText(entry, state.enc[entry.id] || 'auto');
    const t = Tables.parseAuto(d.text);
    return t.rowCount > 1 && t.colCount > 1 && t.rowCount <= 50000;
  }
  function conversionsFor(entry) {
    const v = entry.verdict, out = [];
    const add = (group, id, label, desc) => out.push({ group, id, label, desc });
    if (v.ext && v.nameMatches !== true) {
      add('Name', 'rename', 'Save with the right name (.' + v.ext + ')', 'Saves a copy named ' + baseName(entry.name) + '.' + v.ext + ' — the type the bytes really are.');
    }
    if (namesOn()) {
      const cleanNm = Names.cleanName(entry.name);
      if (cleanNm !== entry.name) {
        add('Name', 'clean-copy', 'Save a copy with a clean name (' + cleanNm + ')', 'English letters and no unsafe characters. The copy is saved as "' + cleanNm + '"; the original stays as it is.');
        if (Names.canTranslate() && Names.langOf(entry.name)) add('Name', 'clean-en-copy', 'Save a copy with an English name', 'The English engine (' + Names.engineLabel() + ') turns the file name into English words, then the copy is saved with a safe name. Only the name goes to the engine; the file stays on this device.');
      }
    }
    if (v.kind === 'image' && IMG_DECODABLE.includes(v.ext)) {
      add('Image', 'png', 'PNG image (.png)', 'Decoded and saved again as PNG. Keeps transparency.');
      add('Image', 'jpg', 'JPEG image (.jpg)', 'Decoded and saved again as JPEG. Clear parts turn white.');
      add('Image', 'webp', 'WebP image (.webp)', 'Decoded and saved again as WebP. Good for the web.');
    }
    const t = v.kind === 'text' || v.kind === 'code' || v.kind === 'mail';
    if (t) {
      const d = decodeText(entry, state.enc[entry.id] || 'auto');
      add('Text', 'txt', 'Plain text (.txt)', 'Saved as UTF-8 text' + (d.enc !== 'utf-8' ? ' (converted from ' + encName(d.enc) + ')' : '') + '.');
      if (isTabularText(entry)) {
        add('Table', 'csv', 'CSV table (.csv)', 'Rows with commas. Opens in Excel, Calc and any table tool.');
        add('Table', 'tsv', 'TSV table (.tsv)', 'Rows with tabs, for pasting into a sheet.');
        add('Table', 'table-json', 'JSON data (.json)', 'Rows as a list of records (the first row is the header).');
        add('Table', 'table-html', 'HTML table (.html)', 'A small web page with the table.');
      }
      if (v.family === 'JSON data' || v.ext === 'json' || v.ext === 'geojson') {
        add('JSON', 'json-pretty', 'Formatted JSON (.json)', 'Indented, so a person can read it.');
        add('JSON', 'json-min', 'Compact JSON (.json)', 'All extra space removed.');
        add('JSON', 'json-csv', 'CSV table from JSON (.csv)', 'A list of objects or lists becomes rows.');
      }
      if (v.ext === 'html') {
        add('Page', 'html-safe', 'Web page with styles (.html)', 'The page as it looks: styles kept, scripts and forms removed.');
        add('Page', 'html-clean', 'Clean HTML (.html)', 'Scripts, styles, forms and other unsafe tags are removed.');
        add('Page', 'html-txt', 'Plain text from HTML (.txt)', 'Only the words, no tags.');
      }
      if (v.ext === 'md') add('Page', 'md-html', 'HTML page (.html)', 'Markdown turned into a clean web page.');
    }
    if (entry.zip && !READER_KIND[v.ext]) {
      add('Archive', 'zip-extract', 'Unpack all files to a new ZIP (.zip)', 'Every file in the archive, written into a fresh ZIP with the folder names kept.');
      if (namesOn()) {
        const zn = Names.countChanges(entry.zip.entries.map((e) => e.name));
        if (zn) {
          add('Archive', 'zip-clean', 'New ZIP with clean file names', zn + ' of ' + entry.zip.entries.length + ' names inside change to English letters and safe characters. The files inside stay the same.');
          if (Names.canTranslate() && entry.zip.entries.some((e) => Names.langOf(e.name))) add('Archive', 'zip-clean-en', 'New ZIP with English file names (translated on this device)', 'Translates the file names inside the archive, then saves a fresh ZIP. Only the names are translated; the files stay on this device.');
        }
      }
    }
    if (v.ext === 'gz') add('Archive', 'gunzip', 'Unpack the gzip data', 'The one file inside the .gz, saved under its own name.');
    if (READER_KIND[v.ext]) {
      const rk = READER_KIND[v.ext];
      if (rk === 'doc') {
        add('Document', 'doc-txt', 'Plain text (.txt)', 'The words of the document, without styling.');
        add('Document', 'doc-html', 'Clean HTML (.html)', 'The document as a web page with headings, lists and tables.');
      } else if (rk === 'sheet') {
        add('Sheet', 'sheet-csv', 'CSV table (.csv)', 'The cells of the sheet as a comma-separated table.');
        add('Sheet', 'sheet-json', 'JSON data (.json)', 'The cells as a list of records.');
      } else if (rk === 'slides') {
        add('Slides', 'slides-txt', 'Slide outline (.txt)', 'The title and words of every slide, one after the other.');
      }
    }
    if (v.ext === 'pdf') {
      add('PDF', 'pdf-txt', 'Plain text from PDF (.txt)', 'The words of every page, in page order.');
      add('PDF', 'pdf-png', 'Page pictures (PNG files in a ZIP)', 'Each page drawn at 108 DPI and saved as a PNG image.');
    }
    add('Any file', 'base64', 'Base64 text (.txt)', 'The bytes written as Base64 text, for email, code or a data URL.');
    return out;
  }
  function convertHTML(entry) {
    let groups = [], cur = null;
    for (const c of conversionsFor(entry)) {
      if (!cur || cur.name !== c.group) { cur = { name: c.group, items: [] }; groups.push(cur); }
      cur.items.push(c);
    }
    if (entry.error) return '<div class="fc-card fc-msg bad">This file could not be read: ' + esc(entry.error) + '</div>';
    if (entry.big) return '<div class="fc-card fc-msg"><strong>No copies for this large file.</strong> “' + esc(entry.name) + '” is ' + Hash.size(entry.size) + ', larger than ' + Hash.size(BIG_FILE_BYTES) + '. FileCraft reads only its first ' + Hash.size((entry.head || EMPTY_BYTES).length) + ' in the browser, so it cannot make a copy here. The Preview tab can still play or show it, and <em>Rename in Case files</em> changes its name in this list.</div>';
    let out = '<div class="fc-card fc-conv-card"><h3>Make a usable copy</h3><p class="fc-dim">Pick a format. The copy is made here in the browser and goes to your Downloads folder. The original file never changes.</p>';
    if (!groups.length) out += '<p class="fc-dim">No conversions are offered for this type.</p>';
    for (const g of groups) {
      out += '<h4>' + esc(g.name) + '</h4><div class="fc-convs">';
      for (const c of g.items) {
        out += '<button class="fc-conv" data-action="convert" data-conv="' + esc(c.id) + '"><span class="fc-conv-name">' + esc(c.label) + '</span><span class="fc-conv-desc">' + esc(c.desc) + '</span></button>';
      }
      out += '</div>';
    }
    out += '<div class="fc-conv-status" id="fc-conv-status" role="status">' + lastConvHTML(entry) + '</div></div>';
    return out;
  }
  function lastConvHTML(entry) {
    const lc = state.lastConv[entry.id];
    if (!lc) return '<span class="fc-dim">Nothing converted yet.</span>';
    if (lc.error) return '<span class="fc-bad">Could not convert: ' + esc(lc.error) + '</span>';
    return '<span class="fc-ok">Saved ' + esc(lc.name) + ' (' + Hash.size(lc.size) + ') to your Downloads folder.</span> <button class="btn sm" data-action="again">Download it again</button>';
  }

  /* ---------- preview shells ---------- */
  function previewShellHTML(entry) {
    const kind = viewerKind(entry);
    if (entry.error) return '<div class="fc-card fc-msg bad">This file could not be read: ' + esc(entry.error) + '</div>';
    if (kind === 'image') {
      return '<div class="fc-pv-bar"><span class="fc-dim" id="fc-pv-note">Loading picture…</span></div><div class="fc-imgwrap fit" id="fc-pv-body"></div>';
    }
    if (kind === 'pdf') {
      return '<div class="fc-pv-bar"><button class="btn sm" data-action="pdf-prev">◀ Back</button><span class="fc-pv-page" id="fc-pv-note">Loading PDF…</span><button class="btn sm" data-action="pdf-next">Next ▶</button></div><div class="fc-pv-pad" id="fc-pv-body"></div>';
    }
    if (kind === 'zip') {
      const z = entry.zip;
      const rows = z.entries.map((e) => {
        const clickable = !e.dir && !e.encrypted;
        return '<tr>' +
          '<td class="fc-zname"><button class="fc-zbtn" data-action="zip-peek" data-i="' + e.i + '"' + (clickable ? '' : ' disabled') + '>' + esc(e.name) + '</button></td>' +
          '<td class="fc-num">' + (e.dir ? '' : Hash.size(e.size)) + '</td>' +
          '<td class="fc-num">' + (e.dir ? '' : (e.method === 0 ? 'stored' : e.method === 8 ? 'deflated' : 'method ' + e.method)) + '</td>' +
          '<td class="fc-num">' + (e.dir ? '' : esc(fmtDate(e.date.getTime()))) + '</td>' +
          '<td>' + (e.dir ? '' : e.encrypted ? '<span class="fc-pill bad">locked</span>' : '<button class="btn sm" data-action="zip-save" data-i="' + e.i + '">Save</button>') + '</td>' +
          '</tr>';
      }).join('');
      return '<div class="fc-archive-hero" id="fc-archive-hero"><span class="fc-dim" id="fc-archive-note">Looking for a preview picture inside…</span></div>' +
        previewFooterHTML(entry) +
        '<div class="fc-pv-bar"><span class="fc-dim">' + z.entries.length + ' entries · press a file to look inside, or Save to keep it.</span></div>' +
        '<div class="fc-zipcard"><table class="fc-ztable"><thead><tr><th>File</th><th>Size</th><th>Packed</th><th>Date</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '<div class="fc-entry-view" id="fc-entry-view" hidden></div>';
    }
    if (kind === 'archive') {
      const fam = (entry.verdict && entry.verdict.family) || 'archive';
      return '<div class="fc-archive-hero" id="fc-archive-hero">' + archiveKindHTML(entry, 'FileCraft can name this ' + fam + ', but cannot unpack it in the browser.') + '</div>';
    }
    if (kind === 'midi') {
      return '<div class="fc-pv-bar"><button class="btn sm" type="button" data-action="midi-play" id="fc-midi-play">▶ Play</button>' +
        '<button class="btn sm" type="button" data-action="midi-stop" id="fc-midi-stop" disabled>■ Stop</button>' +
        '<input class="fc-midi-seek" id="fc-midi-seek" type="range" min="0" max="1000" step="1" value="0" aria-label="MIDI position">' +
        '<span class="fc-dim fc-midi-time" id="fc-midi-time">0:00 / 0:00</span><span class="fc-dim" id="fc-pv-note">Reading MIDI…</span></div>' +
        '<div class="fc-midi" id="fc-midi-body"></div>';
    }
    if (kind === 'media') {
      const isVideo = entry.verdict.kind === 'video';
      const tag = isVideo ? 'video' : 'audio';
      return '<div class="fc-pv-bar"><span class="fc-dim" id="fc-pv-note">' + esc(entry.verdict.family) + '</span></div>' +
        '<div class="fc-media"><' + tag + ' controls preload="metadata" id="fc-media"></' + tag + '><p class="fc-dim" id="fc-media-note"></p></div>';
    }
    if (kind === 'font') {
      return '<div class="fc-pv-bar"><label class="fc-fontlab">Sample text <input type="text" id="fc-font-text" value="Handgloves 0123" maxlength="60"></label><span class="fc-dim" id="fc-pv-note">Loading font…</span></div>' +
        '<div class="fc-pv-pad fc-fontspec" id="fc-pv-body"><div class="fs" style="font-size:20px">Handgloves 0123</div><div class="fs" style="font-size:36px">Handgloves 0123</div><div class="fs" style="font-size:60px">Handgloves 0123</div></div>';
    }
    if (kind === 'reader') {
      return '<div class="fc-pv-bar"><span class="fc-dim" id="fc-pv-note">Reading document…</span></div><div class="fc-pv-pad" id="fc-pv-body"></div>';
    }
    if (kind === 'text') {
      const v = entry.verdict;
      const modes = textModes(entry);
      const cur = state.pmode[entry.id] || defaultTextMode(entry);
      const d = decodeText(entry, state.enc[entry.id] || 'auto');
      let bar = '';
      if (modes.length) bar += '<span class="fc-seg">' + modes.map(([m, lab]) => '<button class="fc-segbtn' + (m === cur ? ' on' : '') + '" data-action="pmode" data-mode="' + m + '">' + lab + '</button>').join('') + '</span>';
      if (v.kind === 'text' || v.kind === 'code' || v.kind === 'mail') {
        bar += '<label class="fc-enclab">Encoding <select data-change="enc" id="fc-enc">' + ['auto', 'utf-8', 'windows-1252', 'iso88591', 'utf-16le', 'utf-16be'].map((k) => '<option value="' + k + '"' + ((state.enc[entry.id] || 'auto') === k ? ' selected' : '') + '>' + (k === 'auto' ? 'Automatic (' + encName(d.enc) + ')' : encName(k) === k ? encName(k) : k === 'iso88591' ? 'ISO-8859-1' : encName(k)) + '</option>').join('') + '</select></label>';
      }
      bar += '<span class="fc-dim">' + Hash.size(entry.size) + '</span>';
      return '<div class="fc-pv-bar">' + bar + '</div><div class="fc-pv-pad" id="fc-pv-body"></div>';
    }
    // no picture view
    let hx = '';
    const b = entry.bytes || entry.head || EMPTY_BYTES, n = Math.min(b.length, 512);
    for (let i = 0; i < n; i += 16) {
      let line = ('00000000' + i.toString(16).toUpperCase()).slice(-8) + '  ', asc = '';
      for (let j = 0; j < 16; j++) {
        if (i + j < n) { const c = b[i + j]; line += (c < 16 ? '0' : '') + c.toString(16) + ' '; asc += c >= 32 && c < 127 ? (c === 38 ? '&amp;' : c === 60 ? '&lt;' : c === 62 ? '&gt;' : String.fromCharCode(c)) : '·'; }
        else { line += '   '; asc += ' '; }
        if (j === 7) line += ' ';
      }
      hx += line + ' <span class="fc-asc">|' + asc + '|</span>\n';
    }
    const rest = entry.big ? 'the <em>Hex &amp; text</em> tab shows the first ' + Hash.size((entry.head || EMPTY_BYTES).length) + ' of it' : 'the <em>Hex &amp; text</em> tab has all of them';
    return '<div class="fc-card fc-msg"><strong>No picture view for this type.</strong> FileCraft still names it, fingerprints it and reads its bytes. Here are the first 512 bytes; ' + rest + '.<pre class="fc-hex" style="margin-top:12px">' + hx + '</pre></div>';
  }
  function previewFooterHTML(entry) {
    const v = entry.verdict || {};
    const full = fullPathOf(entry) || entry.name || '';
    const loc = folderOfPath(full) || 'Case files';
    return '<div class="fc-pv-foot">' +
      '<div class="fc-pv-path"><span>Full path</span><b>' + esc(full) + '</b>' + copyBtn(full) + '</div>' +
      '<div><span>File</span><b>' + esc(baseFileName(full)) + '</b></div>' +
      '<div><span>Type</span><b>' + esc(typeLabelFor(entry.name, v)) + '</b></div>' +
      '<div><span>Size</span><b>' + Hash.size(entry.size) + '</b></div>' +
      '<div><span>Location</span><b>' + esc(loc) + '</b></div>' +
      '<div><span>Modified</span><b>' + esc(fmtDate(entry.mtime)) + '</b></div>' +
    '</div>';
  }
  /* Safe, styled copy of an HTML page: styles stay, active content goes. */
  function safePageHTML(text) {
    const doc = new DOMParser().parseFromString(String(text || ''), 'text/html');
    doc.querySelectorAll('script, iframe, frame, frameset, object, embed, applet, base').forEach((n) => n.remove());
    doc.querySelectorAll('meta[http-equiv]').forEach((n) => { if (/refresh/i.test(n.getAttribute('http-equiv') || '')) n.remove(); });
    doc.querySelectorAll('link').forEach((n) => {
      const href = (n.getAttribute('href') || '').trim();
      const rel = (n.getAttribute('rel') || '').toLowerCase();
      if (!/^https?:\/\//i.test(href) || !/(^|\s)stylesheet(\s|$)/i.test(rel)) n.remove();
    });
    doc.querySelectorAll('form').forEach((f) => f.replaceWith(...f.childNodes));
    const BAD_ATTR = new Set(['action', 'formaction', 'formmethod', 'formtarget', 'form', 'ping', 'target']);
    for (const el of doc.querySelectorAll('*')) {
      for (const at of [...el.attributes]) {
        const nm = at.name.toLowerCase();
        if (nm.startsWith('on') || BAD_ATTR.has(nm)) el.removeAttribute(at.name);
        else if ((nm === 'href' || nm === 'src' || nm === 'xlink:href' || nm === 'srcset' || nm === 'data') && /^\s*(javascript:|vbscript:|data:text\/html)/i.test(at.value)) el.removeAttribute(at.name);
      }
    }
    return '<!doctype html>\n' + doc.documentElement.outerHTML;
  }
  function textModes(entry) {
    const ext = entry.verdict.ext;
    if (ext === 'csv' || ext === 'tsv') return [['table', 'Table'], ['text', 'Text']];
    if (ext === 'html') return [['page', 'Page'], ['clean', 'Clean'], ['text', 'Source']];
    if (ext === 'md') return [['render', 'Rendered'], ['text', 'Source']];
    return [];
  }
  function defaultTextMode(entry) {
    const ext = entry.verdict.ext;
    if (ext === 'csv' || ext === 'tsv') return 'table';
    if (ext === 'html') return 'page';
    if (ext === 'md') return 'render';
    return 'text';
  }

  /* ---------- preview mounts ---------- */
  function archiveKindHTML(entry, note) {
    const info = catalogInfoForName(entry.name || '');
    const color = (Identify.KINDS[(entry.verdict && entry.verdict.kind) || info.kind] || Identify.KINDS.other).color;
    const chip = info.ext || '? ';
    const z = entry.zip;
    const files = z ? z.entries.filter((e) => !e.dir) : [];
    const total = z ? files.reduce((s, e) => s + e.size, 0) : entry.size;
    return '<div class="fc-archive-kind"><span class="fc-chip" style="--k:' + color + '">' + esc(chip.trim()) + '</span>' +
      '<b>' + esc(typeLabelFor(entry.name, entry.verdict) || info.family) + '</b>' +
      '<small>' + esc(entry.name) + ' · ' + (z ? files.length + ' files · ' : '') + Hash.size(total) + '</small>' +
      (note ? '<small>' + esc(note) + '</small>' : '') + '</div>';
  }
  async function mountArchivePreview(entry, token) {
    const hero = $('fc-archive-hero');
    if (!hero) return;
    const z = entry.zip;
    if (!z) { hero.innerHTML = archiveKindHTML(entry, 'This archive could not be read.'); return; }
    const IMG_RE = /\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i;
    const imgs = z.entries.filter((e) => !e.dir && !e.encrypted && IMG_RE.test(e.name) && e.size > 0 && e.size <= 25 * 1024 * 1024);
    if (!imgs.length) { hero.innerHTML = archiveKindHTML(entry, 'No preview picture inside.'); return; }
    imgs.sort((a, b) => b.size - a.size);
    const named = imgs.find((e) => /(^|[\\/])(preview|thumb|thumbnail|cover|brush)[^\\/]*\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i.test(e.name));
    const pick = named || imgs[0];
    try {
      const data = await Zip.extract(entry.bytes, pick, 25 * 1024 * 1024);
      if (token !== state.renderToken) return;
      const v = Identify.identify(data, pick.name);
      const mime = v.mime || 'application/octet-stream';
      if (!BROWSER_IMAGE.includes(v.ext)) { hero.innerHTML = archiveKindHTML(entry, 'The picture inside is a type this browser cannot draw.'); return; }
      const url = trackUrl(URL.createObjectURL(new Blob([data], { type: mime })));
      hero.innerHTML = '<img class="fc-archive-img" alt="Preview from ' + esc(entry.name) + ': ' + esc(pick.name) + '" src="' + esc(url) + '">';
    } catch (e) {
      if (token !== state.renderToken) return;
      hero.innerHTML = archiveKindHTML(entry, 'Could not read the preview picture: ' + ((e && e.message) || String(e)));
    }
  }
  async function mountPreview(entry, token) {
    const kind = viewerKind(entry);
    if (kind === 'image') return mountImage(entry, token);
    if (kind === 'pdf') return mountPdf(entry, token);
    if (kind === 'zip') return mountArchivePreview(entry, token);
    if (kind === 'midi') return mountMidi(entry, token);
    if (kind === 'media') return mountMedia(entry, token);
    if (kind === 'font') return mountFont(entry, token);
    if (kind === 'reader') return mountReader(entry, token);
    if (kind === 'text') return mountText(entry, token);
    return;
  }

  async function mountImage(entry, token) {
    const body = $('fc-pv-body'), note = $('fc-pv-note');
    if (!body) return;
    if (!BROWSER_IMAGE.includes(entry.verdict.ext)) {
      body.innerHTML = '<div class="fc-msg bad">This browser cannot draw ' + esc(entry.verdict.family) + ' files. Try the Convert tab or the Hex tab.</div>';
      if (note) note.textContent = '';
      return;
    }
    const url = trackUrl(URL.createObjectURL(new Blob([entry.bytes], { type: entry.verdict.mime || 'application/octet-stream' })));
    const img = new Image();
    img.alt = 'Preview of ' + entry.name;
    img.onload = () => {
      if (token !== state.renderToken) return;
      const w = img.naturalWidth, h = img.naturalHeight;
      if (note) note.textContent = (w && h ? w + ' × ' + h + ' pixels · ' : '') + 'shown ' + (entry.name);
    };
    img.onerror = () => {
      if (token !== state.renderToken) return;
      body.innerHTML = '<div class="fc-msg bad">The browser could not draw this image. The bytes are ' + esc(entry.verdict.family) + ', but this browser has no decoder for it.</div>';
      if (note) note.textContent = '';
    };
    img.src = url;
    body.innerHTML = '';
    body.classList.toggle('fit', state.pzoom[entry.id] !== '100');
    body.appendChild(img);
    const bar = body.previousElementSibling;
    if (bar) {
      const b = document.createElement('button');
      b.className = 'btn sm fc-zoomb';
      b.dataset.action = 'img-zoom';
      b.textContent = state.pzoom[entry.id] === '100' ? 'Fit to window' : 'Actual size (100%)';
      bar.appendChild(b);
    }
  }

  function textPre(lines, capLines) {
    const total = lines.length;
    const shown = lines.slice(0, capLines);
    const wrap = document.createElement('div');
    wrap.className = 'fc-code';
    const gut = document.createElement('pre');
    gut.className = 'fc-gutter';
    gut.setAttribute('aria-hidden', 'true');
    gut.textContent = shown.map((_, i) => i + 1).join('\n');
    const pre = document.createElement('pre');
    pre.className = 'fc-pre';
    pre.textContent = shown.join('\n');
    wrap.appendChild(gut);
    wrap.appendChild(pre);
    return { wrap, total, shown: shown.length };
  }

  async function mountText(entry, token) {
    const body = $('fc-pv-body');
    if (!body) return;
    const v = entry.verdict;
    const mode = textModes(entry).length ? (state.pmode[entry.id] || defaultTextMode(entry)) : 'text';
    const d = decodeText(entry, state.enc[entry.id] || 'auto');
    const text = d.text;
    body.innerHTML = '';
    if (v.ext === 'html' && (mode === 'page' || mode === 'clean')) {
      const clean = mode === 'clean';
      const info = document.createElement('p');
      info.className = 'fc-note';
      info.textContent = clean
        ? 'Clean preview: only the words, headings, lists, tables and links of the page. Styles, scripts and forms are removed.'
        : 'Page preview: the page shows with its own styles. Scripts, forms and pop-ups are off. Pictures and style sheets that point to the web load from the web.';
      const frame = document.createElement('iframe');
      frame.className = 'fc-frame';
      frame.setAttribute('sandbox', '');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.setAttribute('title', clean ? 'Clean page preview (no styles or scripts)' : 'Web page preview (scripts are off)');
      frame.srcdoc = clean
        ? '<!doctype html><html><head><meta charset="utf-8"><style>body{font:15px/1.5 system-ui,sans-serif;padding:16px;color:#1b2430;background:#fff;margin:0}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:3px 6px}</style></head><body>' + Doc.cleanHtml(text) + '</body></html>'
        : safePageHTML(text);
      body.appendChild(info);
      body.appendChild(frame);
      return;
    }
    if (v.ext === 'md' && mode === 'render') {
      const div = document.createElement('div');
      div.className = 'fc-doc';
      div.innerHTML = Doc.cleanHtml(Doc.mdToHtml(text));
      body.appendChild(div);
      return;
    }
    if (mode === 'table') {
      const t = Tables.parseAuto(text);
      if (!t.rows.length) { body.innerHTML = '<p class="fc-dim">No rows found.</p>'; return; }
      const info = document.createElement('p');
      info.className = 'fc-note';
      info.textContent = t.rowCount + ' rows × ' + t.colCount + ' columns' + (t.truncated ? ' (cut at ' + Tables.MAX_ROWS.toLocaleString('en-US') + ' rows)' : '') + (t.rowCount > 300 ? ' — showing the first 300 rows' : '') + '.';
      const wrap = document.createElement('div');
      wrap.className = 'fc-tablewrap';
      wrap.innerHTML = Tables.htmlTable(t.rows, { maxRows: 300, maxCols: 40 });
      body.appendChild(info);
      body.appendChild(wrap);
      return;
    }
    let showText = text;
    let lead = null;
    if (v.family === 'JSON data' && mode === 'text') {
      try { showText = JSON.stringify(JSON.parse(text), null, 2); lead = 'Formatted for reading. The file itself is unchanged.'; } catch (e) { lead = 'This looks like JSON but does not parse: ' + e.message; }
    }
    const lines = showText.split(/\r\n|\r|\n/);
    const cap = 5000;
    const { wrap, total, shown } = textPre(lines, cap);
    if (lead) { const p = document.createElement('p'); p.className = 'fc-note'; p.textContent = lead; body.appendChild(p); }
    if (total > shown) { const p = document.createElement('p'); p.className = 'fc-note'; p.textContent = 'Showing the first ' + shown.toLocaleString('en-US') + ' of ' + total.toLocaleString('en-US') + ' lines. The Convert tab takes the whole file.'; body.appendChild(p); }
    body.appendChild(wrap);
  }

  /* ---------- document reader ---------- */
  function readerFile(entry) {
    const ext = entry.verdict.ext || 'bin';
    return new File([entry.bytes], baseName(entry.name) + '.' + ext, { type: entry.verdict.mime || 'application/octet-stream' });
  }
  function readDoc(entry) {
    if (!entry.docPromise) {
      entry.docPromise = (async () => {
        if (!Doc) throw new Error('The document reader is not loaded.');
        const res = await Doc.read(readerFile(entry));
        if (!res) throw new Error('The reader has no support for .' + (entry.verdict.ext || '?') + ' files.');
        return res;
      })();
      entry.docPromise.catch(() => { entry.docPromise = null; });
    }
    return entry.docPromise;
  }
  async function mountReader(entry, token) {
    const body = $('fc-pv-body'), note = $('fc-pv-note');
    if (!body) return;
    let res;
    try { res = await readDoc(entry); }
    catch (e) {
      if (token !== state.renderToken) return;
      body.innerHTML = '<div class="fc-msg bad">' + esc(e.message || 'The document could not be read.') + '</div>';
      if (note) note.textContent = '';
      return;
    }
    if (token !== state.renderToken) return;
    body.innerHTML = '';
    if (note) note.textContent = entry.verdict.family + (res.warnings && res.warnings.length ? ' · ' + res.warnings.join(' ') : '');
    if (res.kind === 'sheet') {
      const rows = Tables.cellsToRows(res.cells);
      if (!rows.length) { body.innerHTML = '<p class="fc-dim">The sheet is empty, or its cells could not be read.</p>'; return; }
      const wrap = document.createElement('div'); wrap.className = 'fc-tablewrap';
      wrap.innerHTML = Tables.htmlTable(rows, { maxRows: 300, maxCols: 40 });
      body.appendChild(wrap);
      return;
    }
    if (res.kind === 'slides') {
      const div = document.createElement('div'); div.className = 'fc-slides';
      (res.slides || []).forEach((s, i) => {
        const sec = document.createElement('section'); sec.className = 'fc-slide';
        const h = document.createElement('h4'); h.textContent = 'Slide ' + (i + 1) + ' · ' + (s.title || '');
        sec.appendChild(h);
        const p = document.createElement('pre'); p.textContent = [s.subtitle, s.body].filter(Boolean).join('\n');
        sec.appendChild(p);
        div.appendChild(sec);
      });
      body.appendChild(div);
      return;
    }
    if (res.kind === 'comic' || (res.pictures && res.pictures.length && !res.html)) {
      const grid = document.createElement('div'); grid.className = 'fc-comic';
      (res.pictures || []).slice(0, 60).forEach((pic) => {
        const url = trackUrl(URL.createObjectURL(new Blob([pic.bytes], { type: pic.mime || 'image/jpeg' })));
        const fig = document.createElement('figure');
        const img = document.createElement('img'); img.src = url; img.alt = pic.name || 'page'; img.loading = 'lazy';
        const cap = document.createElement('figcaption'); cap.textContent = pic.name || '';
        fig.appendChild(img); fig.appendChild(cap); grid.appendChild(fig);
      });
      body.appendChild(grid);
      return;
    }
    if (res.html) {
      const div = document.createElement('div'); div.className = 'fc-doc';
      div.innerHTML = Doc.cleanHtml(res.html);
      body.appendChild(div);
      return;
    }
    const pre = document.createElement('pre'); pre.className = 'fc-pre pad'; pre.textContent = res.text || '(No readable text came out of this file.)';
    body.appendChild(pre);
  }

  /* ---------- PDF ---------- */
  async function pdfLoad(entry) {
    const lib = window.pdfjsLib;
    if (!lib) throw new Error('The PDF reader (pdf.js) did not load.');
    try { lib.GlobalWorkerOptions.workerSrc = new URL('js/vendor/pdf.worker.min.js?v=1', window.location.href).href; } catch (e) { /* default worker path */ }
    let rec = state.pdf.get(entry.id);
    if (!rec) {
      const doc = await lib.getDocument({ data: entry.bytes.slice(), isEvalSupported: false }).promise;
      rec = { doc, page: 1 };
      state.pdf.set(entry.id, rec);
    }
    return rec;
  }
  async function pdfRenderPage(rec, pageNo, scale, dpr) {
    const page = await rec.doc.getPage(pageNo);
    const vp = page.getViewport({ scale: scale * (dpr || 1) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return { canvas, page, vp };
  }
  async function mountPdf(entry, token) {
    const body = $('fc-pv-body'), note = $('fc-pv-note');
    if (!body) return;
    let rec;
    try { rec = await pdfLoad(entry); }
    catch (e) {
      if (token !== state.renderToken) return;
      body.innerHTML = '<div class="fc-msg bad">The PDF could not be opened: ' + esc(e.message || String(e)) + '</div>';
      if (note) note.textContent = '';
      return;
    }
    if (token !== state.renderToken) return;
    if (rec.page < 1) rec.page = 1;
    if (rec.page > rec.doc.numPages) rec.page = rec.doc.numPages;
    if (note) note.textContent = 'Page ' + rec.page + ' of ' + rec.doc.numPages;
    try {
      body.classList.add('fc-pdf');
      const wrapW = Math.max(200, (body.clientWidth || 720) - 24);
      let top = Math.max(0, body.getBoundingClientRect().top);
      const mobile = window.innerWidth <= 920;
      if (mobile) {
        const main = document.querySelector('.fc-main');
        const mainTop = main ? main.getBoundingClientRect().top : 0;
        top = 154 + Math.max(0, top - mainTop);
      }
      const availH = Math.max(180, window.innerHeight - top - (mobile ? 215 : 140));
      const probe = await rec.doc.getPage(rec.page);
      const base = probe.getViewport({ scale: 1 });
      const scale = Math.max(0.2, Math.min(2.5, Math.min(wrapW / base.width, availH / base.height)));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const { canvas } = await pdfRenderPage(rec, rec.page, scale, dpr);
      if (token !== state.renderToken) return;
      canvas.className = 'fc-pdfcanvas';
      canvas.style.width = Math.round(canvas.width / dpr) + 'px';
      canvas.style.height = Math.round(canvas.height / dpr) + 'px';
      body.innerHTML = '';
      body.appendChild(canvas);
    } catch (e) {
      if (token !== state.renderToken) return;
      body.innerHTML = '<div class="fc-msg bad">This page could not be drawn: ' + esc(e.message || String(e)) + '</div>';
    }
  }

  /* ---------- MIDI player (Build 99) ---------- */
  function midiStop() {
    const fn = state.midiStop;
    state.midiStop = null;
    if (typeof fn === 'function') { try { fn(); } catch (e) { /* page is closing the player */ } }
  }
  function mountMidi(entry, token) {
    const M = window.FileCraftMidi, body = $('fc-midi-body'), note = $('fc-pv-note');
    const playB = $('fc-midi-play'), stopB = $('fc-midi-stop'), seek = $('fc-midi-seek'), timeL = $('fc-midi-time');
    if (!body) return;
    const info = (M && typeof M.parse === 'function') ? M.parse(entry.bytes) : { ok: false, error: 'The MIDI player code did not load.' };
    if (!info.ok) {
      if (note) note.textContent = 'MIDI';
      body.innerHTML = '<div class="fc-card fc-msg bad">This MIDI file could not be read: ' + esc(info.error || 'unknown error') + '. The <em>Hex &amp; text</em> tab shows the bytes.</div>';
      if (playB) playB.disabled = true;
      if (seek) seek.disabled = true;
      return;
    }
    const fmtTime = (s) => { s = Math.max(0, Math.floor(Number(s) || 0)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };
    const insts = (info.programs || []).map((p) => M.instrumentName(p));
    if (info.drums) insts.push('Drums (channel 10)');
    const tracks = (info.tracks || []).filter(Boolean);
    body.innerHTML = '<div class="fc-midi-info"><div class="fc-midi-badge">MIDI</div><div>' +
      '<div class="fc-midi-line"><b>Format ' + esc(String(info.format)) + '</b> · ' + esc(String(info.trackCount)) + ' track' + (info.trackCount === 1 ? '' : 's') + ' · ' + esc(fmtTime(info.duration)) + ' · ' + esc(info.notes.length.toLocaleString()) + ' notes' + (info.truncated ? ' (first ' + esc(M.MAX_NOTES.toLocaleString()) + ' played)' : '') + '</div>' +
      '<div class="fc-dim">' + esc(String(info.bpm)) + ' BPM' + (info.timeSignature ? ' · ' + esc(info.timeSignature.num + '/' + info.timeSignature.den) : '') + (info.smpte ? ' · SMPTE timing' : '') + ((info.tempos || []).length > 1 ? ' · ' + esc(String(info.tempos.length)) + ' tempo changes' : '') + '</div>' +
      '<div class="fc-dim fc-midi-tracks">Tracks: ' + esc(tracks.join(' · ') || 'none') + '</div>' +
      '<div class="fc-dim fc-midi-insts">Instruments: ' + esc(insts.length ? insts.join(' · ') : 'none found') + '</div>' +
      '<div class="fc-dim">Plays with a small built-in synth in this browser. The file is not changed and nothing is uploaded.</div>' +
      '</div></div>';
    if (note) note.textContent = 'MIDI · ' + info.notes.length + ' notes · ' + fmtTime(info.duration);
    const total = Math.max(0.1, info.duration);
    const notes = info.notes;
    let ctx = null, master = null, timer = null, playing = false, pausedAt = 0, startAt = 0, idx = 0, sources = [];
    const updateTime = (pos) => {
      if (timeL) timeL.textContent = fmtTime(pos) + ' / ' + fmtTime(info.duration);
      if (seek) seek.value = String(Math.round(Math.max(0, Math.min(1, pos / total)) * 1000));
    };
    const stopSources = () => {
      for (const s of sources) { try { s.stop(); } catch (e) { /* already stopped */ } }
      sources = [];
    };
    const hardStop = () => {
      if (timer) { clearInterval(timer); timer = null; }
      stopSources();
      if (ctx) { try { ctx.close(); } catch (e) { /* already closed */ } ctx = null; master = null; }
      playing = false; pausedAt = 0; startAt = 0; idx = 0;
      if (playB) playB.textContent = '▶ Play';
      if (stopB) stopB.disabled = true;
      updateTime(0);
    };
    state.midiStop = hardStop;
    const pause = () => {
      if (!playing || !ctx) return;
      const pos = Math.min(info.duration, pausedAt + Math.max(0, ctx.currentTime - startAt));
      if (timer) { clearInterval(timer); timer = null; }
      stopSources();
      try { ctx.close(); } catch (e) { /* already closed */ }
      ctx = null; master = null; playing = false; pausedAt = pos;
      if (playB) playB.textContent = '▶ Play';
      updateTime(pos);
    };
    const scheduleNote = (n, from, t0) => {
      const when = t0 + Math.max(0, n.time - from);
      const osc = ctx.createOscillator(), g = ctx.createGain();
      const drums = n.channel === 9;
      osc.type = drums ? 'square' : (M.waveForProgram ? M.waveForProgram(n.program) : 'triangle');
      const freq = 440 * Math.pow(2, (n.midi - 69) / 12);
      osc.frequency.value = drums ? Math.min(1600, freq * 2) : freq;
      const peak = Math.max(0.02, (n.velocity / 127) * (drums ? 0.2 : 0.16));
      const dur = drums ? Math.min(0.1, n.dur) : Math.max(0.04, n.dur);
      const a = 0.006, r = drums ? 0.04 : 0.09;
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(peak, when + a);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.55), when + Math.min(dur, Math.max(a + 0.01, dur * 0.4)));
      g.gain.setValueAtTime(Math.max(0.0001, peak * 0.55), when + dur);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur + r);
      osc.connect(g); g.connect(master);
      osc.start(when); osc.stop(when + dur + r + 0.02);
      const src = { stop: () => { try { osc.stop(); } catch (e) { /* not started yet */ } } };
      sources.push(src);
      osc.onended = () => { const i = sources.indexOf(src); if (i >= 0) sources.splice(i, 1); try { osc.disconnect(); g.disconnect(); } catch (e) { /* already gone */ } };
    };
    const begin = (fromSec) => {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { if (note) note.textContent = 'This browser cannot play MIDI audio.'; return; }
      try { ctx = new AC(); } catch (e) { if (note) note.textContent = 'This browser cannot play MIDI audio: ' + (e.message || String(e)); return; }
      if (ctx.state === 'suspended' && ctx.resume) { try { ctx.resume(); } catch (e) { /* resume refused */ } }
      master = ctx.createGain(); master.gain.value = 0.9;
      if (ctx.createDynamicsCompressor) {
        const comp = ctx.createDynamicsCompressor();
        master.connect(comp); comp.connect(ctx.destination);
      } else master.connect(ctx.destination);
      pausedAt = Math.max(0, Math.min(Number(fromSec) || 0, Math.max(0, info.duration - 0.05)));
      startAt = ctx.currentTime + 0.06;
      idx = notes.findIndex((n) => n.time + n.dur >= pausedAt);
      if (idx < 0) idx = notes.length;
      playing = true;
      if (playB) playB.textContent = '⏸ Pause';
      if (stopB) stopB.disabled = false;
      const run = () => {
        if (!ctx || !playing) return;
        const pos = pausedAt + Math.max(0, ctx.currentTime - startAt);
        while (idx < notes.length && notes[idx].time < pos + 0.4) {
          const n = notes[idx++];
          if (n.time + n.dur < pos) continue;
          scheduleNote(n, pausedAt, startAt);
        }
        if (ctx.currentTime >= startAt && pos >= info.duration + 0.15) {
          hardStop();
          if (note) note.textContent = 'Playback finished · ' + notes.length + ' notes.';
          return;
        }
        updateTime(Math.min(pos, info.duration));
      };
      run();
      timer = setInterval(run, 50);
    };
    if (playB) playB.addEventListener('click', () => { if (playing) pause(); else begin(pausedAt); });
    if (stopB) stopB.addEventListener('click', () => { hardStop(); });
    if (seek) seek.addEventListener('input', () => {
      const pos = (Number(seek.value) / 1000) * total;
      const wasPlaying = playing;
      if (wasPlaying) hardStop();
      pausedAt = Math.max(0, Math.min(pos, Math.max(0, info.duration - 0.05)));
      updateTime(pausedAt);
      if (wasPlaying) begin(pausedAt);
    });
    updateTime(0);
  }
  /* ---------- media + font ---------- */
  function mountMedia(entry, token) {
    const m = $('fc-media');
    if (!m) return;
    let url;
    if (entry.bytes) url = trackUrl(URL.createObjectURL(new Blob([entry.bytes], { type: entry.verdict.mime })));
    else if (entry.remoteUrl) url = entry.remoteUrl;
    else url = trackUrl(URL.createObjectURL(entry.file));
    m.src = url;
    const note = $('fc-media-note');
    const onMeta = () => {
      if (token !== state.renderToken || !note) return;
      const parts = [];
      if (isFinite(m.duration)) {
        const s = Math.round(m.duration);
        parts.push(Math.floor(s / 3600) + ':' + ('0' + (Math.floor(s / 60) % 60)).slice(-2) + ':' + ('0' + (s % 60)).slice(-2));
      }
      if (m.videoWidth) parts.push(m.videoWidth + ' × ' + m.videoHeight + ' pixels');
      note.textContent = parts.length ? 'Length ' + parts[0] + (parts[1] ? ' · ' + parts[1] : '') : 'Length unknown until it plays.';
    };
    m.addEventListener('loadedmetadata', onMeta);
    m.addEventListener('error', () => { if (note) note.textContent = 'This browser cannot play ' + entry.verdict.family + '. The bytes still open in the Hex tab or save with the right name.'; });
  }
  async function mountFont(entry, token) {
    const note = $('fc-pv-note'), body = $('fc-pv-body');
    if (!body) return;
    try {
      const face = new FontFace('FCPreview' + entry.id, entry.bytes.slice().buffer);
      await face.load();
      document.fonts.add(face);
      if (token !== state.renderToken) return;
      if (note) note.textContent = entry.verdict.family + ' · loaded for preview';
      const input = $('fc-font-text');
      const apply = () => {
        body.style.fontFamily = '"FCPreview' + entry.id + '"';
        if (input) body.querySelectorAll('.fs').forEach((el) => { el.textContent = input.value || 'Handgloves 0123'; });
      };
      body.querySelectorAll('.fs').forEach((el) => { el.style.fontFamily = '"FCPreview' + entry.id + '"'; });
      if (input) input.addEventListener('input', apply);
    } catch (e) {
      if (token !== state.renderToken) return;
      body.innerHTML = '<div class="fc-msg bad">The font could not be loaded for preview: ' + esc(e.message || String(e)) + '</div>';
      if (note) note.textContent = '';
    }
  }

  /* ---------- zip peek / save ---------- */
  async function zipPeek(entry, i) {
    const view = $('fc-entry-view');
    if (!view) return;
    const e = entry.zip.entries[i];
    if (!e) return;
    view.hidden = false;
    view.innerHTML = '<p class="fc-dim">Reading ' + esc(e.name) + '…</p>';
    try {
      const data = await Zip.extract(entry.bytes, e, Zip.MAX_ENTRY);
      const v = Identify.identify(data, e.name);
      const head = '<div class="fc-entry-head"><strong>' + esc(e.name) + '</strong> <span class="fc-dim">· ' + Hash.size(e.size) + ' · ' + esc(v.family) + '</span><span class="fc-entry-acts"><button class="btn sm" data-action="zip-save" data-i="' + i + '">Save file</button><button class="btn sm" data-action="zip-close">Close</button></span></div>';
      view.innerHTML = head;
      const pad = document.createElement('div'); pad.className = 'fc-pv-pad';
      const hexView = () => {
        const pre = document.createElement('pre'); pre.className = 'fc-hex';
        let hx = ''; const n = Math.min(data.length, 512);
        for (let k = 0; k < n; k += 16) {
          let line = ('00000000' + k.toString(16).toUpperCase()).slice(-8) + '  ', asc = '';
          for (let j = 0; j < 16; j++) {
            if (k + j < n) { const c = data[k + j]; line += (c < 16 ? '0' : '') + c.toString(16) + ' '; asc += c >= 32 && c < 127 ? String.fromCharCode(c) : '·'; }
            else { line += '   '; asc += ' '; }
          }
          hx += line + ' |' + asc.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '|\n';
        }
        pre.innerHTML = hx;
        return pre;
      };
      if (v.ext === 'html' || v.mime === 'text/html') {
        const dt = Identify.detectText(data);
        const pageText = decodeWith(dt ? dt.enc : 'utf-8', data);
        const info = document.createElement('p'); info.className = 'fc-note';
        info.textContent = 'Page preview: the page shows with its own styles. Scripts and forms are off.';
        const frame = document.createElement('iframe'); frame.className = 'fc-frame'; frame.setAttribute('sandbox', ''); frame.setAttribute('referrerpolicy', 'no-referrer'); frame.setAttribute('title', 'Web page preview (scripts are off)'); frame.srcdoc = safePageHTML(pageText);
        pad.appendChild(info); pad.appendChild(frame);
      } else if (v.mime === 'application/pdf' || v.ext === 'pdf') {
        pad.innerHTML = '<div class="fc-pv-bar"><button class="btn sm" disabled>◀ Back</button><span class="fc-pv-page">Loading PDF…</span><button class="btn sm" disabled>Next ▶</button></div><div class="fc-zpdf"></div>';
        const note = pad.querySelector('.fc-pv-page'), btns = pad.querySelectorAll('.fc-pv-bar .btn'), holder = pad.querySelector('.fc-zpdf');
        const prevB = btns[0], nextB = btns[1];
        try {
          const lib = window.pdfjsLib;
          if (!lib) throw new Error('The PDF reader (pdf.js) did not load.');
          try { lib.GlobalWorkerOptions.workerSrc = new URL('js/vendor/pdf.worker.min.js?v=1', window.location.href).href; } catch (err) { /* default worker path */ }
          const doc = await lib.getDocument({ data: data.slice(), isEvalSupported: false }).promise;
          const st = { page: 1 };
          const draw = async () => {
            note.textContent = 'Page ' + st.page + ' of ' + doc.numPages + ' · ' + Hash.size(data.length);
            prevB.disabled = st.page <= 1; nextB.disabled = st.page >= doc.numPages;
            const wrapW = Math.max(200, (view.clientWidth || 720) - 32);
            const probe = await doc.getPage(st.page);
            const base = probe.getViewport({ scale: 1 });
            const scale = Math.max(0.25, Math.min(2.5, wrapW / (base.width || 612)));
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            const { canvas } = await pdfRenderPage({ doc }, st.page, scale, dpr);
            canvas.className = 'fc-pdfcanvas';
            canvas.style.width = Math.round(canvas.width / dpr) + 'px';
            canvas.style.height = Math.round(canvas.height / dpr) + 'px';
            holder.innerHTML = ''; holder.appendChild(canvas);
          };
          prevB.addEventListener('click', () => { if (st.page > 1) { st.page--; draw(); } });
          nextB.addEventListener('click', () => { if (st.page < doc.numPages) { st.page++; draw(); } });
          await draw();
        } catch (err) {
          note.textContent = 'The PDF could not be drawn here: ' + (err.message || String(err));
          holder.innerHTML = ''; holder.appendChild(hexView());
        }
      } else if (v.kind === 'image' && BROWSER_IMAGE.includes(v.ext)) {
        const url = trackUrl(URL.createObjectURL(new Blob([data], { type: v.mime })));
        const img = document.createElement('img'); img.className = 'fc-entry-img'; img.src = url; img.alt = e.name;
        pad.appendChild(img);
      } else if (v.kind === 'text' || v.kind === 'code' || v.kind === 'mail') {
        const d = decodeWith(v.text || Identify.detectText(data) ? (v.text || Identify.detectText(data).enc) : 'utf-8', data);
        const pre = document.createElement('pre'); pre.className = 'fc-pre pad';
        pre.textContent = d.length > 200000 ? d.slice(0, 200000) + '\n… (cut for preview)' : d;
        pad.appendChild(pre);
      } else {
        pad.appendChild(hexView());
      }
      view.appendChild(pad);
    } catch (err) {
      view.innerHTML = '<div class="fc-msg bad">' + esc(err.message || String(err)) + '</div>';
    }
  }
  async function zipSave(entry, i) {
    const e = entry.zip.entries[i];
    if (!e) return;
    try {
      const data = await Zip.extract(entry.bytes, e);
      const rawName = baseFileName(e.name) || 'file';
      const safeName = Names && typeof Names.cleanName === 'function' ? Names.cleanName(rawName) : rawName;
      download(safeName, data, 'application/octet-stream');
      toast('Saved ' + safeName);
    } catch (err) { toast('Could not save: ' + (err.message || err)); }
  }

  /* ---------- clean names: English letters and safe names ---------- */
  function namesOn() { return !!(Names && typeof Names.cleanName === 'function'); }
  function isZipArchiveEntry(entry) { return !!(entry && entry.zip && !READER_KIND[(entry.verdict || {}).ext]); }
  function convStatus(entry, text) {
    if (!entry || entry.id !== state.active) return;
    const el = $('fc-conv-status');
    if (el) el.innerHTML = '<span class="fc-dim">' + esc(text) + '</span>';
  }
  function updateTempName(entry, newName) {
    const cat = window.FileCraftCatalog;
    if (!entry || !entry.tempKey || !cat || typeof cat.tempUpdate !== 'function') return;
    Promise.resolve(cat.tempUpdate(entry.tempKey, { name: newName })).catch(() => {});
  }
  function replaceNamePrefix(p, oldName, newName) {
    const s = String(p || '');
    if (s === oldName) return newName;
    if (s.indexOf(oldName + '/') === 0) return newName + s.slice(oldName.length);
    if (s === '/' + oldName) return '/' + newName;
    if (s.indexOf('/' + oldName + '/') === 0) return '/' + newName + s.slice(oldName.length + 1);
    return s;
  }
  function renameCaseEntry(entry, newName) {
    if (!entry || !newName || entry.name === newName) return;
    const oldName = entry.name;
    if (entry.type === 'folder') {
      entry.name = newName;
      if (entry.node) {
        entry.node.name = newName;
        const walk = (n) => {
          if (n.path) n.path = replaceNamePrefix(n.path, oldName, newName);
          for (const d of n.dirs || []) walk(d);
          for (const f of n.files || []) { if (f.path) f.path = replaceNamePrefix(f.path, oldName, newName); }
        };
        walk(entry.node);
      }
      for (const e of state.entries) {
        if (e.hidden && e.sourceFile && typeof e.name === 'string') {
          const np = replaceNamePrefix(e.name, oldName, newName);
          if (np !== e.name) e.name = np;
        }
      }
    } else {
      entry.name = newName;
      if (entry.file && entry.file instanceof Blob) {
        try { entry.file = new File([entry.file], newName, { type: entry.file.type || '', lastModified: entry.file.lastModified || Date.now() }); } catch (e) { /* keep the old File */ }
      }
    }
    updateTempName(entry, newName);
  }
  /* Rename a folder inside a Case files folder (list only, not on disk): the node, its paths and opened files. */
  function renameCaseSubdir(entry, row) {
    if (!entry || entry.type !== 'folder' || !entry.node || !row || !row.node) return false;
    const node = row.node;
    const newRel = String(row.newRel || '');
    const newName = newRel.slice(newRel.lastIndexOf('/') + 1);
    if (!newName) return false;
    const rootPath = String(entry.node.path || entry.name || '');
    const oldPrefix = String(node.path || '');
    const newPrefix = rootPath + '/' + newRel;
    if (!oldPrefix || (oldPrefix === newPrefix && node.name === newName)) return false;
    node.name = newName;
    const fix = (p) => {
      const s = String(p || '');
      if (s === oldPrefix) return newPrefix;
      if (s.indexOf(oldPrefix + '/') === 0) return newPrefix + s.slice(oldPrefix.length);
      return s;
    };
    const walk = (n) => {
      if (n.path) n.path = fix(n.path);
      for (const d of n.dirs || []) walk(d);
      for (const f of n.files || []) { if (f.path) f.path = fix(f.path); }
    };
    walk(node);
    for (const e of state.entries) {
      if (e && e.hidden && typeof e.name === 'string') {
        if (e.name === oldPrefix) e.name = newPrefix;
        else if (e.name.indexOf(oldPrefix + '/') === 0) e.name = newPrefix + e.name.slice(oldPrefix.length);
      }
    }
    return true;
  }
  /* Write the renamed folder tree to the Temp record, so the new folder names come back after reload. */
  function updateTempFolderTree(entry) {
    const cat = window.FileCraftCatalog;
    if (!cat || typeof cat.tempUpdate !== 'function' || !entry || !entry.tempKey || entry.type !== 'folder') return;
    (async () => {
      try {
        const budget = { files: 0, bytes: 0, over: false };
        const tree = await serializeStoredNode(entry.node, budget);
        if (!tree || budget.over) return;
        await cat.tempUpdate(entry.tempKey, { tree: tree, size: budget.bytes });
      } catch (e) { /* Temp keeps the old folder tree */ }
    })();
  }
  async function collectCleanFolderDirs(node, rel, out) {
    if (!node) return;
    await loadFolderNode(node);
    if (node.error) return;
    for (const d of node.dirs || []) {
      const r = rel ? rel + '/' + d.name : d.name;
      out.push({ rel: r, name: d.name, node: d });
      await collectCleanFolderDirs(d, r, out);
    }
  }
  async function collectCleanFolderFiles(node, rel, out) {
    if (!node) return;
    await loadFolderNode(node);
    if (node.error) return;
    for (const d of node.dirs || []) await collectCleanFolderFiles(d, rel ? rel + '/' + d.name : d.name, out);
    for (const f of node.files || []) out.push({ rel: rel ? rel + '/' + f.name : f.name, file: f.file || null, size: f.size || 0, error: f.error || '' });
  }
  /* Clean names: remember the mode, the ZIP tick and the tick of each name between runs. */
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
  async function buildCleanPlan(roots, opts) {
    opts = opts || {};
    const translate = !!opts.translate;
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};
    const savedTicks = opts.ticks && typeof opts.ticks === 'object' ? opts.ticks : {};
    const nopts = opts.short ? { short: true } : undefined;
    const plan = { roots: [], dirs: [], folderFiles: [], archives: [], translate: translate, short: !!opts.short };
    const cleanedInfo = async (name) => (translate ? Names.englishNameInfo(name, onStatus, nopts) : Names.cleanNameInfo(name, nopts));
    const rootCands = [], rootLimits = [];
    for (const entry of roots) { const info = await cleanedInfo(entry.name); rootCands.push(info.name); rootLimits.push(info.limit || 0); }
    const rootPlan = Names.planPaths(rootCands, nopts);
    for (let i = 0; i < roots.length; i++) {
      const entry = roots[i];
      const changed = rootPlan[i].newName !== entry.name;
      const saved = Object.prototype.hasOwnProperty.call(savedTicks, entry.name) ? !!savedTicks[entry.name] : null;
      const lim = rootLimits[i] || rootPlan[i].limit || 0;
      plan.roots.push({ entry: entry, oldName: entry.name, newName: rootPlan[i].newName, changed: changed, checked: saved !== null ? (saved && changed) : changed, savedTick: saved, tried: false, rowBusy: false, note: '', forced: undefined, hasInner: false, shortened: lim > 0, cutLimit: lim });
    }
    for (const entry of roots) {
      if (entry.type !== 'folder') continue;
      const dirsOut = [], filesOut = [];
      await collectCleanFolderDirs(entry.node, '', dirsOut);
      await collectCleanFolderFiles(entry.node, '', filesOut);
      const items = [];
      for (const d of dirsOut) {
        const info = await cleanedInfo(d.name);
        items.push({ rel: d.rel, dir: true, name: info.name, shortened: !!info.shortened, limit: info.limit || 0 });
      }
      for (const f of filesOut) {
        const base = f.rel.slice(f.rel.lastIndexOf('/') + 1);
        const info = await cleanedInfo(base);
        items.push({ rel: f.rel, dir: false, name: info.name, shortened: !!info.shortened, limit: info.limit || 0 });
      }
      const tp = typeof Names.planTree === 'function' ? Names.planTree(items, nopts) : items.map((it, i) => ({ oldRel: it.rel, newRel: it.rel, shortened: false, limit: 0 }));
      for (let i = 0; i < dirsOut.length; i++) {
        const d = dirsOut[i], r = tp[i];
        plan.dirs.push({ entry: entry, node: d.node, oldRel: d.rel, newRel: r.newRel, changed: r.newRel !== d.rel, shortened: !!r.shortened, cutLimit: r.limit || 0, tickKey: 'dir:' + entry.name + '/' + d.rel });
      }
      for (let i = 0; i < filesOut.length; i++) {
        const f = filesOut[i], r = tp[dirsOut.length + i];
        plan.folderFiles.push({ entry: entry, oldRel: f.rel, newRel: r.newRel, changed: r.newRel !== f.rel, shortened: !!r.shortened, cutLimit: r.limit || 0, file: f.file, size: f.size, error: f.error });
      }
    }
    /* A clean folder with renamed folders inside can be ticked too, so Rename in Case files can rename them. */
    for (const r of plan.roots) {
      if (r.entry.type !== 'folder') continue;
      r.hasInner = plan.dirs.some((d) => d.entry === r.entry && d.changed);
      if (r.hasInner && !r.changed && r.savedTick === null && !translate) r.checked = true;
    }
    for (const entry of roots) {
      if (!isZipArchiveEntry(entry)) continue;
      const entries = entry.zip.entries;
      const cands = [], limFlags = [];
      for (let i = 0; i < entries.length; i++) {
        const dir = !!entries[i].dir || /\/$/.test(entries[i].name);
        const info = translate ? await Names.englishPathInfo(entries[i].name, onStatus, nopts) : Names.cleanPathInfo(entries[i].name, nopts);
        let c = info.path || 'file';
        if (dir && !/\/$/.test(c)) c += '/';
        cands.push(c); limFlags.push(info.limit || 0);
      }
      const pp = Names.planPaths(cands, nopts);
      for (let i = 0; i < entries.length; i++) {
        pp[i].oldName = entries[i].name; pp[i].changed = pp[i].newName !== entries[i].name;
        const lim = limFlags[i] || pp[i].limit || 0;
        pp[i].limit = lim; pp[i].shortened = lim > 0;
      }
      const r = plan.roots.find((x) => x.entry === entry);
      plan.archives.push({ entry: entry, oldName: entry.name, newName: r ? r.newName : entry.name, entries: pp, entriesChanged: pp.filter((x) => x.changed).length, encrypted: entries.filter((e) => e.encrypted).length });
    }
    return plan;
  }
  async function buildCleanZip(plan, zipToo, useRoots) {
    const LIMIT = 700 * 1024 * 1024;
    const files = [];
    let total = 0, locked = 0, skipped = 0;
    const add = (name, data) => {
      total += data.length;
      if (total > LIMIT) throw new Error('The files are larger than 700 MB. Save a smaller group, or use one file at a time.');
      files.push({ name: name, data: data });
    };
    for (const r of (useRoots || plan.roots)) {
      const entry = r.entry;
      if (entry.type === 'folder') {
        const ff = plan.folderFiles.filter((x) => x.entry === entry);
        if (!ff.length) { add(r.newName.replace(/\/+$/, '') + '/', new Uint8Array(0)); continue; }
        for (const f of ff) {
          const nm = r.newName + '/' + (zipToo ? f.newRel : f.oldRel);
          if (!f.file) { skipped++; continue; }
          if ((f.size || 0) > BIG_FILE_BYTES) throw new Error('"' + f.oldRel + '" is ' + Hash.size(f.size) + ', larger than ' + Hash.size(BIG_FILE_BYTES) + '. FileCraft cannot put it in a clean ZIP copy in the browser. Untick it to save the other ticked names.');
          let data;
          try { data = new Uint8Array(await f.file.arrayBuffer()); } catch (e) { skipped++; continue; }
          add(nm, data);
        }
        continue;
      }
      if (isZipArchiveEntry(entry) && zipToo) {
        const a = plan.archives.find((x) => x.entry === entry);
        if (a && a.entriesChanged) {
          if (a.encrypted) { locked += a.encrypted; add(r.newName, entry.bytes); continue; }
          const entries = entry.zip.entries;
          const inner = [];
          let innerBytes = 0;
          for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            const nm = a.entries[i].newName;
            if (e.dir) { inner.push({ name: /\/$/.test(nm) ? nm : nm + '/', data: new Uint8Array(0) }); continue; }
            const data = await Zip.extract(entry.bytes, e, Math.min(Zip.MAX_ENTRY, 200 * 1024 * 1024));
            innerBytes += data.length;
            if (innerBytes > LIMIT / 2) throw new Error('The archive "' + entry.name + '" holds more than 350 MB unpacked. Save it alone with Convert.');
            inner.push({ name: nm, data: data });
          }
          const rebuilt = await Zip.make(inner, { deflate: true });
          add(r.newName, rebuilt);
          continue;
        }
      }
      if (!entry.bytes && !entry.error) throw new Error('"' + entry.name + '" is ' + Hash.size(entry.size) + ', larger than ' + Hash.size(BIG_FILE_BYTES) + '. FileCraft cannot put it in a clean ZIP copy in the browser. Untick it to save the other ticked names.');
      add(r.newName, entry.bytes || new Uint8Array(0));
    }
    if (!files.length) throw new Error('There are no files to save.');
    const zipped = await Zip.make(files, { deflate: true });
    let note = '';
    if (locked) note = locked + ' locked archive entr' + (locked === 1 ? 'y was' : 'ies were') + ' kept inside the original archive.';
    else if (skipped) note = skipped + ' file' + (skipped === 1 ? ' was' : 's were') + ' skipped because it could not be read.';
    const count = files.filter((f) => !/\/$/.test(f.name)).length;
    return { name: 'clean-file-names.zip', bytes: zipped, files: count, note: note };
  }
  async function zipCleanConvert(entry, translate) {
    const entries = entry.zip.entries;
    const cands = [];
    for (let i = 0; i < entries.length; i++) {
      const dir = !!entries[i].dir || /\/$/.test(entries[i].name);
      let c = translate ? await Names.englishPath(entries[i].name, (t) => convStatus(entry, t)) : Names.cleanPath(entries[i].name);
      if (!c) c = 'file';
      if (dir && !/\/$/.test(c)) c += '/';
      cands.push(c);
    }
    const planned = Names.planPaths(cands);
    const cleanArchiveName = Names.cleanName(entry.name) === entry.name ? baseName(entry.name) + '-clean.zip' : Names.cleanName(entry.name);
    if (entries.some((e) => e.encrypted)) {
      return { name: cleanArchiveName, bytes: entry.bytes, mime: 'application/zip', note: 'This archive has locked entries. FileCraft saved it unchanged, under the clean name.' };
    }
    const files = [];
    let sum = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const nm = planned[i].newName;
      if (e.dir) { files.push({ name: nm, data: new Uint8Array(0) }); continue; }
      const data = await Zip.extract(entry.bytes, e, Math.min(Zip.MAX_ENTRY, 200 * 1024 * 1024));
      sum += data.length;
      if (sum > Zip.MAX_TOTAL) throw new Error('The unpacked files are larger than ' + Hash.size(Zip.MAX_TOTAL) + '. This archive is too large for a new ZIP here.');
      files.push({ name: nm, data: data });
    }
    if (!files.length) throw new Error('This archive has no files.');
    const zipped = await Zip.make(files, { deflate: true });
    let n = 0;
    for (let i = 0; i < entries.length; i++) if (planned[i].newName !== entries[i].name) n++;
    return { name: cleanArchiveName, bytes: zipped, mime: 'application/zip', note: n + ' of ' + entries.length + ' names inside were changed.' };
  }
  async function openCleanNamesDialog() {
    if (!namesOn()) { toast('Name tools are not loaded. Reload the page and try again.'); return; }
    if (document.body.classList.contains('lib-mode')) leaveLibrary();
    const roots = state.entries.filter((e) => !e.hidden);
    if (!roots.length) { toast('Open files or a folder first.'); return; }
    const canWords = Names.canTranslate();
    const savedPrefs = loadCleanPrefs();
    const cfg = { title: 'Clean file names', sub: 'English letters and safe characters for downloads, folders and ZIP archives. Files stay on this device.', wide: true, html: '', msg: '', buttons: [] };
    let mode = savedPrefs.mode === 'words' && canWords ? 'words' : 'letters';
    let zipToo = savedPrefs.zipToo !== undefined ? !!savedPrefs.zipToo : true;
    let shortNames = !!savedPrefs.short;
    let token = 0, busy = true, plan = null, statusText = '', errText = '', forcing = false;
    const savedCaseTicks = () => { const m = loadCleanPrefs().caseTicks; return m && typeof m === 'object' ? m : {}; };
    const rememberCaseTicks = () => {
      if (!plan) return;
      const m = Object.assign({}, savedCaseTicks());
      for (const x of plan.roots) m[x.oldName] = !!x.checked;
      saveCleanPrefs({ caseTicks: m, mode: mode, zipToo: zipToo, short: shortNames });
    };
    const tickedRoots = () => (plan ? plan.roots.filter((x) => x.checked) : []);
    const counts = () => {
      const sel = tickedRoots();
      const ids = new Set(sel.map((x) => x.entry));
      const r = sel.filter((x) => x.changed).length;
      const d = plan ? plan.dirs.filter((x) => ids.has(x.entry) && x.changed).length : 0;
      const ff = plan && zipToo ? plan.folderFiles.filter((x) => ids.has(x.entry) && x.changed).length : 0;
      const ze = plan && zipToo ? plan.archives.reduce((s, a) => s + (ids.has(a.entry) ? a.entriesChanged : 0), 0) : 0;
      const zfiles = plan && zipToo ? plan.archives.reduce((s, a) => s + (ids.has(a.entry) && a.entriesChanged && !a.encrypted ? a.entries.length : 0), 0) : 0;
      return { sel: sel.length, r: r, d: d, ff: ff, ze: ze, zfiles: zfiles, total: r + d + ff + ze };
    };
    const controlsHTML = () => {
      const dis = busy ? ' disabled' : '';
      return '<div class="fc-clean-opts">' +
        '<label class="fc-clean-opt"><input type="radio" name="fc-clean-mode" value="letters"' + (mode === 'letters' ? ' checked' : '') + dis + '> <b>English letters</b> <span class="fc-dim">— pinyin, romaji or letter by letter. Fast, and works offline.</span></label>' +
        '<label class="fc-clean-opt' + (canWords ? '' : ' fc-off') + '"><input type="radio" name="fc-clean-mode" value="words"' + (mode === 'words' ? ' checked' : '') + (canWords ? dis : ' disabled') + '> <b>English words</b> <span class="fc-dim">— turns the names into English with ' + esc(Names.engineLabel()) + '.</span></label>' +
        (!canWords ? '<p class="fc-clean-note">English words are off: this browser has no built-in translator and no engine is set up. Press Language AI… at the top to pick one, or use English letters.</p>' : '') +
        '<label class="fc-clean-zip"><input type="checkbox" id="fc-clean-zip"' + (zipToo ? ' checked' : '') + dis + '> Also clean the names of files inside ZIP archives.</label>' +
        '<label class="fc-clean-opt"><input type="checkbox" id="fc-clean-short"' + (shortNames ? ' checked' : '') + dis + '> <b>Shorter names</b> <span class="fc-dim">— stop long names at ' + Names.MAX_LEN + ' characters (whole words, extension kept). Off: keep the full name and shorten only to fit a ' + Names.SAVE_MAX_LEN + '-character save limit.</span></label>' +
      '</div>';
    };
    const cutNote = (lim) => '<span class="fc-clean-cut"> — shortened to fit the ' + (lim || Names.MAX_LEN) + '-character ' + ((lim && lim === Names.SAVE_MAX_LEN) ? 'save limit' : 'limit') + '</span>';
    const rowHTML = (oldName, newName, limit) => '<tr><td>' + esc(oldName) + '</td><td class="fc-clean-arrow" aria-hidden="true">→</td><td>' + esc(newName) + (limit ? cutNote(limit) : '') + '</td></tr>';
    const rootRowHTML = (x, i) => {
      const canTick = !busy && (x.changed || mode === 'words' || x.hasInner);
      const tip = !x.changed && mode !== 'words' && !x.hasInner ? 'This name is already clean.' : (!x.changed && !x.hasInner ? 'Tick to try an English translation of this name too.' : (!x.changed ? 'Tick to rename the folders inside this folder in Case files.' : 'Tick to rename this item.'));
      const retry = (mode === 'words' && !x.changed && x.note && !x.rowBusy && !busy) ? ' <button class="fc-mini" type="button" data-clean-retry="' + i + '" title="Ask the translator again for this name, without the saved answer.">Try again</button>' : '';
      const cell = x.rowBusy ? '<span class="fc-dim">Translating…</span>'
        : (x.changed ? esc(x.newName) + (x.shortened ? cutNote(x.cutLimit) : '') : (x.hasInner && mode !== 'words' ? '<span class="fc-dim">folders inside change</span>' : '<span class="fc-dim">' + (x.note ? esc(x.note) : 'no change') + '</span>' + retry));
      return '<tr class="fc-clean-row' + (x.checked ? '' : ' fc-off') + (x.changed ? '' : ' fc-same') + '">' +
        '<td class="fc-clean-pick"><input type="checkbox" data-clean-tick="' + i + '"' + (x.checked ? ' checked' : '') + (canTick ? '' : ' disabled') + ' title="' + esc(tip) + '" aria-label="Select ' + esc(x.oldName) + '"></td>' +
        '<td>' + esc(x.oldName) + '</td><td class="fc-clean-arrow" aria-hidden="true">→</td><td>' + cell + '</td></tr>';
    };
    const rowsHTML = () => {
      const out = [];
      const rootShown = [];
      plan.roots.forEach((x, i) => { if (x.changed || mode === 'words' || x.hasInner) rootShown.push({ x: x, i: i }); });
      if (rootShown.length) {
        const tickable = rootShown.filter((o) => o.x.changed || mode === 'words' || o.x.hasInner);
        const on = tickable.filter((o) => o.x.checked).length;
        out.push('<h4>In Case files (' + rootShown.length + ')</h4><table class="fc-clean-table fc-clean-root"><thead><tr><th class="fc-clean-pick"><input type="checkbox" id="fc-clean-all"' + (on > 0 && on === tickable.length ? ' checked' : '') + (busy || !tickable.length ? ' disabled' : '') + ' title="Tick or untick all names" aria-label="Select all names"></th><th>Old name</th><th></th><th>New name</th></tr></thead><tbody>');
        rootShown.forEach((o) => out.push(rootRowHTML(o.x, o.i)));
        out.push('</tbody></table>');
      }
      if (plan.dirs && plan.dirs.length) {
        const ids = new Set(tickedRoots().map((x) => x.entry));
        const dirRows = plan.dirs.filter((x) => x.changed && ids.has(x.entry));
        if (dirRows.length) {
          const rootOf = (entry) => { const r = plan.roots.find((q) => q.entry === entry); return r ? r.newName : entry.name; };
          out.push('<h4>Folders inside — Case files and new ZIP (' + dirRows.length + ')</h4><table class="fc-clean-table"><thead><tr><th></th><th>Old folder</th><th></th><th>New folder</th></tr></thead><tbody>');
          for (const x of dirRows) out.push('<tr class="fc-clean-row"><td></td><td>' + esc(x.entry.name + '/' + x.oldRel) + '/</td><td class="fc-clean-arrow" aria-hidden="true">→</td><td>' + esc(rootOf(x.entry) + '/' + x.newRel) + '/' + (x.shortened ? cutNote(x.cutLimit) : '') + '</td></tr>');
          out.push('</tbody></table>');
        }
      }
      if (zipToo) {
        const ids = new Set(tickedRoots().map((x) => x.entry));
        const ff = plan.folderFiles.filter((x) => x.changed && ids.has(x.entry));
        if (ff.length) {
          const rootOf = (entry) => { const r = plan.roots.find((q) => q.entry === entry); return r ? r.newName : entry.name; };
          out.push('<h4>Inside folders — new ZIP only (' + ff.length + ')</h4><table class="fc-clean-table"><thead><tr><th>Old name</th><th></th><th>New name</th></tr></thead><tbody>');
          ff.slice(0, 60).forEach((x) => out.push(rowHTML(x.entry.name + '/' + x.oldRel, rootOf(x.entry) + '/' + x.newRel, x.shortened ? x.cutLimit : 0)));
          out.push('</tbody></table>');
          if (ff.length > 60) out.push('<p class="fc-dim">… and ' + (ff.length - 60) + ' more in the new ZIP.</p>');
        }
        for (const a of plan.archives) {
          if (!a.entriesChanged || !ids.has(a.entry)) continue;
          const rows = a.entries.filter((e) => e.changed);
          out.push('<h4>Inside ZIP: ' + esc(a.oldName) + ' (' + rows.length + ' of ' + a.entries.length + ')</h4>');
          if (a.encrypted) out.push('<p class="fc-clean-note">This archive has ' + a.encrypted + ' locked entr' + (a.encrypted === 1 ? 'y' : 'ies') + '. FileCraft cannot unpack them, so the original archive is saved under the new name, with its old names inside.</p>');
          out.push('<table class="fc-clean-table"><tbody>');
          rows.slice(0, 40).forEach((e) => out.push(rowHTML(e.oldName, e.newName, e.shortened ? e.limit : 0)));
          out.push('</tbody></table>');
          if (rows.length > 40) out.push('<p class="fc-dim">… and ' + (rows.length - 40) + ' more in the new ZIP.</p>');
        }
      }
      return out.join('');
    };
    const summaryHTML = (c) => {
      const bits = [];
      if (c.r) bits.push(c.r + ' in Case files');
      if (c.d) bits.push(c.d + ' folder' + (c.d === 1 ? '' : 's') + ' inside folders');
      if (c.ff) bits.push(c.ff + ' inside folders (new ZIP)');
      if (c.ze) bits.push(c.ze + ' inside ZIP archives' + (c.zfiles ? ' (' + c.zfiles + ' files in the new ZIP)' : ''));
      const already = plan.roots.filter((x) => !x.changed).length + (zipToo ? plan.folderFiles.filter((x) => !x.changed).length + plan.archives.reduce((s, a) => s + a.entries.filter((e) => !e.changed).length, 0) : 0);
      return '<b>' + c.total + ' name' + (c.total === 1 ? '' : 's') + ' will change:</b> ' + esc(bits.join(' · ')) + '.' + (already ? ' ' + already + ' other name' + (already === 1 ? ' is' : 's are') + ' already clean.' : '');
    };
    const buttonsFor = (c) => {
      const b = [{ label: 'Cancel', act: closeDialog }];
      if (!busy && plan && c.total > 0) {
        if (c.r > 0 || c.d > 0) b.push({ label: 'Rename in Case files', act: renameAct });
        b.push({ label: 'Save clean copies (ZIP)', primary: true, act: saveAct });
      }
      return b;
    };
    const paintActs = () => {
      const acts = $('fc-dialog-acts');
      if (!acts) return;
      acts.innerHTML = '';
      (cfg.buttons || []).forEach((b, i) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' fc-danger' : '');
        el.dataset.dialogAct = String(i);
        el.textContent = b.label;
        acts.appendChild(el);
      });
    };
    const setStatus = (t) => { statusText = t || ''; const el = $('fc-clean-status'); if (el) el.textContent = statusText; };
    const draw = () => {
      const c = counts();
      let body = controlsHTML() + '<div id="fc-clean-status" class="fc-clean-status" role="status">' + esc(statusText || '') + '</div>';
      if (!busy && plan) {
        const rows = rowsHTML();
        if (c.total > 0) {
          body += '<p class="fc-clean-sum" id="fc-clean-sum">' + summaryHTML(c) + '</p>' + rows;
          body += '<p class="fc-clean-note">Tick the names to change, then press Rename in Case files or Save clean copies (ZIP). Rename in Case files changes the list here only: the ticked folder names, and the names of folders inside a ticked folder; the names of files inside folders and the names inside ZIP archives change only in the new ZIP. Files and folders on disk keep their old names. Save clean copies makes one new ZIP with only the ticked items, under their new names, with the same file contents. Unticked items stay as they are and are not in the ZIP. New names changed by FileCraft end with (FCCor) before the extension(s).' + (mode === 'words' ? ' Names that look English are sent to the translator only when you tick them.' : '') + '</p>';
        } else {
          const anyUnticked = plan.roots.some((x) => x.changed && !x.checked);
          const hidden = plan.folderFiles.some((x) => x.changed) || plan.archives.some((a) => a.entriesChanged);
          const msg = anyUnticked ? 'No ticked names change. Tick a name in the table above to rename it.' : (hidden && !zipToo ? 'No names in Case files change. Turn on "Also clean the names of files inside ZIP archives" to clean names in folders and archives too.' : 'All names are already clean: English letters and no unsafe characters.');
          body += '<p class="fc-clean-sum" id="fc-clean-sum">' + msg + '</p>' + rows;
        }
      }
      if (errText) body += '<p class="fc-clean-err" role="alert">' + esc(errText) + '</p>';
      cfg.html = body;
      cfg.msg = '';
      cfg.buttons = buttonsFor(c);
      openDialog(cfg);
      if (!busy) wireControls();
    };
    const wireControls = () => {
      const body = $('fc-dialog-body');
      if (!body) return;
      body.querySelectorAll('input[name="fc-clean-mode"]').forEach((inp) => {
        inp.addEventListener('change', () => {
          if (busy || !inp.checked || inp.value === mode) return;
          mode = inp.value;
          saveCleanPrefs({ mode: mode, zipToo: zipToo });
          refresh();
        });
      });
      const zb = $('fc-clean-zip');
      if (zb) zb.addEventListener('change', () => { if (busy) return; zipToo = !!zb.checked; saveCleanPrefs({ zipToo: zipToo, mode: mode }); draw(); });
      const sb = $('fc-clean-short');
      if (sb) sb.addEventListener('change', () => { if (busy) return; shortNames = !!sb.checked; saveCleanPrefs({ short: shortNames }); refresh(); });
      body.querySelectorAll('input[data-clean-tick]').forEach((inp) => {
        inp.addEventListener('change', () => {
          if (busy || !plan) return;
          const x = plan.roots[Number(inp.dataset.cleanTick)];
          if (!x) return;
          x.checked = !!inp.checked;
          rememberCaseTicks();
          if (x.checked && mode === 'words' && !x.changed && !x.tried) { queueForce([x]); return; }
          paintSelection();
        });
      });
      body.querySelectorAll('[data-clean-retry]').forEach((b) => {
        b.addEventListener('click', () => {
          if (busy || !plan) return;
          const x = plan.roots[Number(b.dataset.cleanRetry)];
          if (!x || x.rowBusy) return;
          forceRoot(x, true);
        });
      });
      const all = $('fc-clean-all');
      if (all) all.addEventListener('change', () => {
        if (busy || !plan) return;
        const on = !!all.checked;
        const need = [];
        for (const x of plan.roots) {
          if (!x.changed && mode !== 'words' && !x.hasInner) continue;
          x.checked = on;
          if (on && mode === 'words' && !x.changed && !x.hasInner && !x.tried) need.push(x);
        }
        rememberCaseTicks();
        paintSelection();
        if (need.length) queueForce(need);
      });
      const allBox = $('fc-clean-all');
      if (allBox && plan) {
        const tickable = plan.roots.filter((x) => x.changed || mode === 'words' || x.hasInner);
        const on = tickable.filter((x) => x.checked).length;
        allBox.checked = on > 0 && on === tickable.length;
        allBox.indeterminate = on > 0 && on < tickable.length;
      }
    };
    const paintSelection = () => {
      if (!plan || busy) return;
      const c = counts();
      const body = $('fc-dialog-body');
      if (body) {
        body.querySelectorAll('input[data-clean-tick]').forEach((inp) => {
          const x = plan.roots[Number(inp.dataset.cleanTick)];
          if (!x) return;
          inp.checked = !!x.checked;
          const tr = inp.closest('tr');
          if (tr) { tr.classList.toggle('fc-off', !x.checked); tr.classList.toggle('fc-same', !x.changed); }
        });
        const all = $('fc-clean-all');
        if (all) {
          const tickable = plan.roots.filter((x) => x.changed || mode === 'words' || x.hasInner);
          const on = tickable.filter((x) => x.checked).length;
          all.checked = on > 0 && on === tickable.length;
          all.indeterminate = on > 0 && on < tickable.length;
        }
        const sum = $('fc-clean-sum');
        if (sum) sum.innerHTML = c.total > 0 ? summaryHTML(c) : 'No ticked names change. Tick a name in the table above to rename it.';
      }
      cfg.buttons = buttonsFor(c);
      paintActs();
    };
    const recalcRoots = () => {
      const cands = plan.roots.map((r) => (r.forced !== undefined ? r.forced : r.newName));
      const pp = Names.planPaths(cands, shortNames ? { short: true } : undefined);
      for (let i = 0; i < plan.roots.length; i++) {
        const r = plan.roots[i];
        r.newName = pp[i].newName;
        r.changed = r.newName !== r.oldName;
        r.cutLimit = (r.forcedShort !== undefined ? (r.forcedLimit || 0) : (r.cutLimit || 0)) || pp[i].limit || 0;
        r.shortened = r.cutLimit > 0;
      }
    };
    const forceRoot = async (x, fresh) => {
      if (!x || x.rowBusy) return;
      x.tried = true; x.rowBusy = true;
      const idx = plan.roots.indexOf(x);
      const inp = document.querySelector('input[data-clean-tick="' + idx + '"]');
      const tr = inp ? inp.closest('tr') : null;
      if (tr && tr.lastElementChild) tr.lastElementChild.innerHTML = '<span class="fc-dim">Translating…</span>';
      setStatus('Translating "' + x.oldName + '" with auto-detect…');
      try {
        const res = await Names.englishNameInfo(x.oldName, (t) => setStatus(t), { force: true, fresh: !!fresh, short: shortNames });
        x.forced = res.name; x.forcedShort = !!res.shortened; x.forcedLimit = res.limit || 0;
      } catch (e) {
        x.note = 'Could not translate: ' + ((e && e.message) || String(e));
      }
      x.rowBusy = false;
      setStatus('');
      if (state.dialog !== cfg || !plan) return;
      recalcRoots();
      if (x.changed) { x.checked = true; x.note = ''; }
      else { x.checked = false; if (!x.note) x.note = 'no English change'; }
      rememberCaseTicks();
      draw();
    };
    const queueForce = async (list) => {
      if (forcing) return;
      forcing = true;
      try {
        for (const x of list) {
          if (!x.checked) continue;
          await forceRoot(x);
        }
      } finally { forcing = false; }
    };
    const renameAct = () => {
      if (busy || !plan) return;
      const c = counts();
      if (!c.r && !c.d) return;
      let n = 0, nf = 0;
      for (const r of plan.roots) if (r.checked && r.changed) { renameCaseEntry(r.entry, r.newName); n++; }
      const ids = new Set(tickedRoots().map((x) => x.entry));
      const touched = new Set();
      for (const d of plan.dirs) {
        if (!d.changed || !ids.has(d.entry)) continue;
        if (renameCaseSubdir(d.entry, d)) { nf++; touched.add(d.entry); }
      }
      for (const e of touched) updateTempFolderTree(e);
      closeDialog();
      render();
      const bits = [];
      if (n) bits.push(n + ' item' + (n === 1 ? '' : 's'));
      if (nf) bits.push(nf + ' folder' + (nf === 1 ? '' : 's') + ' inside folders');
      toast('Renamed ' + bits.join(' and ') + ' in Case files. Size, type and other facts stay the same. Files and folders on disk keep their old names.');
    };
    const saveAct = () => {
      if (busy || !plan) return;
      const c = counts();
      if (!c.total) return;
      busy = true; errText = ''; statusText = 'Building clean-file-names.zip…';
      draw();
      (async () => {
        try {
          const res = await buildCleanZip(plan, zipToo, tickedRoots());
          const size = download(res.name, res.bytes, 'application/zip');
          closeDialog();
          toast('Saved ' + res.name + ' (' + res.files + ' file' + (res.files === 1 ? '' : 's') + ', ' + Hash.size(size) + ') to Downloads.' + (res.note ? ' ' + res.note : ''));
        } catch (e) {
          busy = false; statusText = ''; errText = 'Could not save the ZIP: ' + ((e && e.message) || e);
          draw();
        }
      })();
    };
    const refresh = async () => {
      const my = ++token;
      busy = true; plan = null; errText = '';
      statusText = mode === 'words' ? 'Getting English words for the names…' : 'Reading names…';
      draw();
      try {
        const p = await buildCleanPlan(roots, {
          translate: mode === 'words',
          ticks: savedCaseTicks(),
          short: shortNames,
          onStatus: (t) => { if (my === token) { statusText = t; const el = $('fc-clean-status'); if (el) el.textContent = t; } },
        });
        if (my !== token || !state.dialog || state.dialog !== cfg) return;
        plan = p;
        statusText = '';
      } catch (e) {
        if (my !== token || !state.dialog || state.dialog !== cfg) return;
        busy = false; statusText = ''; errText = (e && e.message) || String(e);
        draw();
        return;
      }
      busy = false;
      draw();
    };
    refresh();
  }

  /* ---------- conversions ---------- */
  function pageWrap(title, inner) {
    return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>body{font:16px/1.5 Georgia,serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1b2430}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px 8px;text-align:left}code,pre{font-family:ui-monospace,monospace}</style></head><body>\n' + inner + '\n</body></html>\n';
  }
  function wrapText(s, width) {
    let out = '';
    for (let i = 0; i < s.length; i += width) out += s.slice(i, i + width) + '\n';
    return out;
  }
  function docTextFromHtml(raw) {
    const inner = Doc.cleanHtml(String(raw || ''));
    return Doc.htmlToPlainText ? Doc.htmlToPlainText(inner) : inner.replace(/<[^>]+>/g, '');
  }
  async function imageConvert(entry, fmt) {
    const mime = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[fmt];
    const url = URL.createObjectURL(new Blob([entry.bytes], { type: entry.verdict.mime || 'application/octet-stream' }));
    try {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('This browser cannot decode this image type.')); img.src = url; });
      let w = img.naturalWidth || 0, h = img.naturalHeight || 0;
      if (!w || !h) { w = 1024; h = 1024; }
      const cap = 6000;
      if (Math.max(w, h) > cap) { const k = cap / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
      const c = document.createElement('canvas');
      c.width = Math.max(1, w); c.height = Math.max(1, h);
      const ctx = c.getContext('2d');
      if (fmt === 'jpg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((res) => c.toBlob(res, mime, fmt === 'png' ? undefined : 0.92));
      if (!blob) throw new Error('The browser could not encode ' + fmt.toUpperCase() + '.');
      return { name: baseName(entry.name) + '.' + fmt, bytes: new Uint8Array(await blob.arrayBuffer()), mime };
    } finally { URL.revokeObjectURL(url); }
  }
  async function pdfTextConvert(entry) {
    const rec = await pdfLoad(entry);
    const pages = Math.min(rec.doc.numPages, 400);
    const out = [];
    for (let p = 1; p <= pages; p++) {
      const page = await rec.doc.getPage(p);
      const content = await page.getTextContent();
      let line = '', lastY = null, text = '';
      for (const item of (content.items || [])) {
        const y = item.transform ? Math.round(item.transform[5]) : 0;
        if (lastY !== null && Math.abs(y - lastY) > 2) { text += line.replace(/\s+$/, '') + '\n'; line = ''; }
        line += String(item.str || '') + (item.hasEOL ? '\n' : '');
        lastY = y;
      }
      text += line;
      out.push(text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
    }
    const joined = out.join('\n\n' + '—'.repeat(8) + ' page break ' + '—'.repeat(8) + '\n\n') + '\n';
    return { name: baseName(entry.name) + '.txt', text: joined, mime: 'text/plain;charset=utf-8', note: pages < rec.doc.numPages ? 'First ' + pages + ' pages of ' + rec.doc.numPages + '.' : '' };
  }
  async function pdfPngConvert(entry) {
    const rec = await pdfLoad(entry);
    const maxPages = Math.min(rec.doc.numPages, 60);
    const files = [];
    for (let p = 1; p <= maxPages; p++) {
      const { canvas } = await pdfRenderPage(rec, p, 1.5, 1);
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
      if (!blob) throw new Error('Page ' + p + ' could not be drawn to a picture.');
      files.push({ name: 'page-' + ('0' + p).slice(-2) + '.png', data: new Uint8Array(await blob.arrayBuffer()) });
    }
    const zipped = await Zip.make(files);
    return { name: baseName(entry.name) + '-pages.zip', bytes: zipped, mime: 'application/zip', note: maxPages < rec.doc.numPages ? 'First ' + maxPages + ' pages of ' + rec.doc.numPages + '.' : '' };
  }
  async function zipExtractConvert(entry) {
    if (!entry.zip) throw new Error('The ZIP structure could not be read.');
    const files = []; let total = 0, skipped = 0;
    const list = entry.zip.entries.filter((e) => !e.dir);
    for (const e of list) {
      if (files.length >= 400 || total >= 200 * 1024 * 1024) { skipped++; continue; }
      if (e.encrypted) { skipped++; continue; }
      try {
        const data = await Zip.extract(entry.bytes, e, Math.min(Zip.MAX_ENTRY, 200 * 1024 * 1024 - total));
        total += data.length;
        files.push({ name: e.name, data });
      } catch (err) { skipped++; }
    }
    if (!files.length) throw new Error('No file could be unpacked from this archive.');
    const zipped = await Zip.make(files, { deflate: true });
    return { name: baseName(entry.name) + '-files.zip', bytes: zipped, mime: 'application/zip', note: files.length + ' of ' + list.length + ' files unpacked' + (skipped ? ', ' + skipped + ' left out' : '') + '.' };
  }
  async function runConvert(entry, id) {
    if (entry.big && !entry.bytes) throw new Error('This file is larger than ' + Hash.size(BIG_FILE_BYTES) + '. FileCraft reads only its first part, so it cannot make this copy.');
    const v = entry.verdict, base = baseName(entry.name);
    const d = () => decodeText(entry, state.enc[entry.id] || 'auto');
    switch (id) {
      case 'rename': return { name: base + '.' + (v.ext || 'bin'), bytes: entry.bytes, mime: v.mime };
      case 'base64': return { name: base + '-base64.txt', text: wrapText(Hash.base64(entry.bytes), 76), mime: 'text/plain;charset=utf-8' };
      case 'png': case 'jpg': case 'webp': return imageConvert(entry, id);
      case 'txt': return { name: base + '.txt', text: d().text, mime: 'text/plain;charset=utf-8' };
      case 'csv': { const t = Tables.parseAuto(d().text); return { name: base + '.csv', text: Tables.toCSV(t.rows), mime: 'text/csv;charset=utf-8' }; }
      case 'tsv': { const t = Tables.parseAuto(d().text); return { name: base + '.tsv', text: Tables.toTSV(t.rows), mime: 'text/tab-separated-values;charset=utf-8' }; }
      case 'table-json': { const t = Tables.parseAuto(d().text); return { name: base + '.json', text: Tables.rowsToJSON(t.rows) + '\n', mime: 'application/json' }; }
      case 'table-html': { const t = Tables.parseAuto(d().text); return { name: base + '.html', text: pageWrap('Table', Tables.htmlTable(t.rows, { maxRows: 50000 })), mime: 'text/html;charset=utf-8' }; }
      case 'json-pretty': { let data; try { data = JSON.parse(d().text); } catch (e) { throw new Error('This is not valid JSON: ' + e.message); } return { name: base + '.json', text: JSON.stringify(data, null, 2) + '\n', mime: 'application/json' }; }
      case 'json-min': { let data; try { data = JSON.parse(d().text); } catch (e) { throw new Error('This is not valid JSON: ' + e.message); } return { name: base + '.json', text: JSON.stringify(data), mime: 'application/json' }; }
      case 'json-csv': { const r = Tables.jsonToRows(d().text); if (r.error) throw new Error(r.error); return { name: base + '.csv', text: Tables.toCSV(r.rows), mime: 'text/csv;charset=utf-8' }; }
      case 'html-safe': return { name: base + '-safe.html', text: safePageHTML(d().text), mime: 'text/html;charset=utf-8' };
      case 'html-clean': { const inner = Doc.cleanHtml(d().text); return { name: base + '.html', text: pageWrap('Clean page', inner), mime: 'text/html;charset=utf-8' }; }
      case 'html-txt': return { name: base + '.txt', text: docTextFromHtml(d().text) + '\n', mime: 'text/plain;charset=utf-8' };
      case 'md-html': { const html = Doc.cleanHtml(Doc.mdToHtml(d().text)); return { name: base + '.html', text: pageWrap('Page', html), mime: 'text/html;charset=utf-8' }; }
      case 'doc-txt': { const res = await readDoc(entry); return { name: base + '.txt', text: (res.text || '') + '\n', mime: 'text/plain;charset=utf-8' }; }
      case 'doc-html': { const res = await readDoc(entry); const inner = res.html ? Doc.cleanHtml(res.html) : Doc.plainToHtml(res.text || ''); return { name: base + '.html', text: pageWrap(entry.verdict.family, inner), mime: 'text/html;charset=utf-8' }; }
      case 'sheet-csv': { const res = await readDoc(entry); return { name: base + '.csv', text: Tables.toCSV(Tables.cellsToRows(res.cells)), mime: 'text/csv;charset=utf-8' }; }
      case 'sheet-json': { const res = await readDoc(entry); return { name: base + '.json', text: Tables.rowsToJSON(Tables.cellsToRows(res.cells)) + '\n', mime: 'application/json' }; }
      case 'slides-txt': {
        const res = await readDoc(entry);
        const text = (res.slides || []).map((s, i) => 'Slide ' + (i + 1) + ': ' + (s.title || '') + (s.subtitle ? '\n  ' + s.subtitle : '') + (s.body ? '\n' + s.body.split('\n').map((l) => '  ' + l).join('\n') : '')).join('\n\n') + '\n';
        return { name: base + '.txt', text, mime: 'text/plain;charset=utf-8' };
      }
      case 'pdf-txt': return pdfTextConvert(entry);
      case 'pdf-png': return pdfPngConvert(entry);
      case 'zip-extract': return zipExtractConvert(entry);
      case 'clean-copy': return { name: Names.cleanName(entry.name), bytes: entry.bytes, mime: v.mime };
      case 'clean-en-copy': return { name: await Names.englishName(entry.name, (t) => convStatus(entry, t)), bytes: entry.bytes, mime: v.mime };
      case 'zip-clean': return zipCleanConvert(entry, false);
      case 'zip-clean-en': return zipCleanConvert(entry, true);
      case 'gunzip': {
        const out = await Zip.gunzip(entry.bytes);
        const nm = /\.gz$/i.test(entry.name) ? entry.name.replace(/\.gz$/i, '') : base + '.out';
        return { name: nm.replace(/^.*[\\/]/, ''), bytes: out, mime: 'application/octet-stream' };
      }
      default: throw new Error('Unknown conversion.');
    }
  }
  function download(name, data, mime) {
    const blob = data instanceof Blob ? data : new Blob([typeof data === 'string' ? data : data], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return blob.size;
  }
  async function doConvert(entry, id) {
    const status = $('fc-conv-status');
    if (status) status.innerHTML = '<span class="fc-dim">Working…</span>';
    try {
      const res = await runConvert(entry, id);
      const size = download(res.name, res.text !== undefined ? res.text : res.bytes, res.mime);
      state.lastConv[entry.id] = { name: res.name, size, bytes: res.bytes, text: res.text, mime: res.mime, note: res.note };
      if (status && entry.id === state.active) status.innerHTML = lastConvHTML(entry);
      toast('Saved ' + res.name);
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      state.lastConv[entry.id] = { error: msg };
      if (status && entry.id === state.active) status.innerHTML = lastConvHTML(entry);
      toast('Could not convert: ' + msg);
    }
  }

  /* ---------- library database link ---------- */
  function dbAddingText() {
    const p = state.dbAdding;
    if (!p) return '';
    if (p.phase === 'reading') return 'Reading folder "' + p.name + '"…' + (p.done ? ' ' + Number(p.done).toLocaleString('en-US') + ' files found' : '');
    if (p.phase === 'saving' && p.total) return 'Saving "' + p.name + '" to "' + p.dbName + '"… ' + p.done + ' of ' + p.total + ' files';
    if (p.phase === 'scanning' && p.total) return 'Scanning "' + p.name + '"… ' + p.done + ' of ' + p.total + ' files';
    if (p.phase === 'copy' && p.total) return 'Copying "' + p.name + '" into "' + p.dbName + '"… ' + p.done + ' of ' + p.total + ' files';
    if (p.phase === 'indexing') return 'Indexing "' + p.name + '" in "' + p.dbName + '"…';
    if (p.total) return 'Adding "' + p.name + '" to "' + p.dbName + '"… ' + p.done + ' of ' + p.total + ' files';
    return 'Adding "' + p.name + '" to "' + p.dbName + '"…';
  }
  function renderDbBar() {
    updateTempNote();
    if (state.dbAdding) scanBegin('dbadd', dbAddingText()); else scanEnd('dbadd');
    renderHomeDb();
    const bar = $('fc-libbar');
    if (!bar) return;
    const lib = state.lib;
    if (!lib || !lib.name) { bar.hidden = true; return; }
    bar.hidden = false;
    const txt = $('fc-libbar-text');
    const temps = tempEntries().length;
    if (txt) {
      if (state.dbAdding) txt.innerHTML = '<b>' + esc(dbAddingText()) + '</b>';
      else if (lib.temp) {
        txt.innerHTML = '<b>Active: ' + esc(lib.name) + '</b> · this browser · ' + temps + ' case item' + (temps === 1 ? '' : 's') + ' not in a database (kept in Temp).' + (temps ? ' Right-click a case file to put it in a named database.' : ' Make a database to keep items in a named place.');
      } else {
        const tempTxt = temps
          ? 'Case items not in a database: ' + temps + ' (kept in Temp)'
          : 'All case items are in a database';
        const nfiles = Number(lib.files || 0);
        txt.innerHTML = '<b>Active database: "' + esc(lib.name) + '"</b> · ' + (lib.browser ? 'this browser' : 'local server') + ' · ' + lib.sources + ' source' + (lib.sources === 1 ? '' : 's') + ' · ' + nfiles.toLocaleString('en-US') + ' file' + (nfiles === 1 ? '' : 's') + ' · ' + Hash.size(lib.bytes || 0) + ' · ' + esc(tempTxt);
      }
    }
  }
  async function refreshDbBar() {
    if (document.body.classList.contains('lib-mode')) return;
    if (state.dbAdding) { renderDbBar(); return; }
    if (!window.FileCraftCatalog || typeof window.FileCraftCatalog.dbSummary !== 'function') { renderDbBar(); return; }
    try {
      const prev = state.lib;
      const [sum, dbs] = await Promise.all([
        window.FileCraftCatalog.dbSummary(),
        typeof window.FileCraftCatalog.listDatabases === 'function' ? window.FileCraftCatalog.listDatabases({ fresh: true }).catch(() => null) : Promise.resolve(null),
      ]);
      if (state.dbAdding) return;
      state.lib = sum || null;
      if (dbs && Array.isArray(dbs.databases) && dbs.databases.length) state.dbs = dbs.databases;
      renderDbBar();
      const changed = !prev || !sum || prev.name !== sum.name || prev.browser !== sum.browser || Boolean(prev.temp) !== Boolean(sum.temp);
      const a = activeEntry();
      if (changed && a && a.type === 'folder') renderMain();
    } catch (e) { renderDbBar(); }
  }
  /* ---------- home page database part: what is in use, use another database or create and use ---------- */
  function homeDbBytes(n) {
    const v = Number(n) || 0;
    if (v < 1024) return v + ' B';
    const units = ['KB', 'MB', 'GB', 'TB'];
    let x = v / 1024, i = 0;
    while (x >= 1024 && i < units.length - 1) { x /= 1024; i++; }
    return (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)) + ' ' + units[i];
  }
  function homeDbInUse() {
    const dbs = state.dbs || [];
    const cur = state.lib || {};
    const slug = cur.slug || '';
    const hit = dbs.find((d) => d.slug === slug) || null;
    if (!hit && !cur.name) return null;
    const out = Object.assign({}, hit || {});
    if (cur.name || cur.slug) {
      out.slug = cur.slug || out.slug || '';
      out.name = cur.name || out.name || '';
      out.temp = Boolean((hit && hit.temp) || cur.temp);
      out.isDefault = Boolean(hit && hit.isDefault);
      if (cur.sources != null) { out.sources = Number(cur.sources) || 0; out.files = Number(cur.files) || 0; out.bytes = Number(cur.bytes) || 0; }
    }
    return out;
  }
  function renderHomeDb() {
    const box = $('fc-homedb');
    if (!box) return;
    const dbs = state.dbs || [];
    const cur = homeDbInUse();
    if (!dbs.length && !cur) { box.hidden = true; return; }
    box.hidden = false;
    const slug = cur ? cur.slug : '';
    const busy = Boolean(state.homeDbBusy || state.dbAdding);
    /* The database in use takes its fresh counts from the summary (the list can be older). */
    const dbView = (d) => (d.slug === slug && cur && cur.sources != null
      ? Object.assign({}, d, { name: cur.name || d.name, sources: cur.sources, files: cur.files, bytes: cur.bytes, temp: Boolean(d.temp || cur.temp) })
      : d);
    const list = $('fc-home-db-list');
    if (list) {
      list.innerHTML = dbs.map((d0) => {
        const d = dbView(d0);
        const tags = [];
        if (d.slug === slug) tags.push('<span class="fc-lib-usetag on">in use</span>');
        if (d.isDefault) tags.push('<span class="fc-lib-usetag">primary</span>');
        if (d.temp) tags.push('<span class="fc-lib-usetag">temp</span>');
        const ns = Number(d.sources) || 0, nf = Number(d.files) || 0;
        const counts = d.sources != null ? ns + ' source' + (ns === 1 ? '' : 's') + ' · ' + nf.toLocaleString('en-US') + ' file' + (nf === 1 ? '' : 's') + ' · ' + homeDbBytes(d.bytes || 0) : '';
        return '<div class="fc-lib-dbrow' + (d.slug === slug ? ' on' : '') + '" data-home-db="' + esc(d.slug) + '"><b>' + esc(d.name) + '</b>' + tags.join('') + (counts ? '<span class="fc-lib-dbcounts">' + counts + '</span>' : '') + '</div>';
      }).join('');
    }
    const sel = $('fc-home-db');
    if (sel) {
      const auto = sel.dataset.auto || '';
      const prev = sel.value;
      sel.innerHTML = dbs.map((d0) => { const d = dbView(d0); return '<option value="' + esc(d.slug) + '">' + esc(d.name) + (d.isDefault && !d.temp ? ' · primary' : '') + (d.sources != null ? ' · ' + (Number(d.sources) || 0) + ' src · ' + (Number(d.files) || 0) + ' files · ' + homeDbBytes(d.bytes || 0) : '') + '</option>'; }).join('');
      const want = dbs.some((d) => d.slug === slug) ? slug : ((dbs.find((d) => d.isDefault) || dbs[0] || {}).slug || '');
      sel.value = (prev && prev !== auto && dbs.some((d) => d.slug === prev)) ? prev : want;
      sel.dataset.auto = want;
      sel.disabled = busy || !dbs.length;
    }
    const useBtn = $('fc-home-db-use');
    if (useBtn) useBtn.disabled = busy || !dbs.length;
    const newBtn = $('fc-home-db-new');
    if (newBtn) { newBtn.disabled = busy; newBtn.textContent = state.homeDbBusy ? 'Working…' : 'Create and use'; }
    const nameIn = $('fc-home-db-name');
    if (nameIn) nameIn.disabled = busy;
    const hint = $('fc-home-db-hint');
    if (hint) {
      if (!cur) hint.textContent = '';
      else {
        const prim = dbs.find((d) => d.isDefault);
        const ns = Number(cur.sources) || 0, nf = Number(cur.files) || 0;
        hint.textContent = 'In use: "' + cur.name + '"' + (cur.temp ? ' (the Temp store)' : '') + (cur.isDefault ? ' · primary (Master DB)' : '') + ' · ' + ns + ' source' + (ns === 1 ? '' : 's') + ' · ' + nf.toLocaleString('en-US') + ' file' + (nf === 1 ? '' : 's') + ' · ' + homeDbBytes(cur.bytes || 0) + '. Primary (Master DB): "' + ((prim && prim.name) || '—') + '". Use and Create and use change only the database in use, then FileCraft opens its files.';
      }
    }
  }
  function setHomeDbError(text) { const el = $('fc-home-db-err'); if (el) el.textContent = text || ''; }
  async function homeUseDb(slug) {
    setHomeDbError('');
    const cat = window.FileCraftCatalog;
    if (!cat || typeof cat.switchDatabaseBySlug !== 'function') { setHomeDbError('The File library is not available.'); return; }
    if (!slug) { setHomeDbError('Pick a database.'); return; }
    if (state.homeDbBusy) return;
    state.homeDbBusy = true; renderHomeDb();
    try {
      const out = await cat.switchDatabaseBySlug(slug, {});
      const nm = (out && out.name) || slug;
      await refreshDbBar();
      toast('Using database "' + nm + '". Opening its files…');
      if (typeof cat.landContent === 'function') cat.landContent();
      openLibraryScreen();
    } catch (e) {
      setHomeDbError('Could not change database: ' + ((e && e.message) || e));
    } finally { state.homeDbBusy = false; renderHomeDb(); }
  }
  async function homeNewDb(name) {
    setHomeDbError('');
    const cat = window.FileCraftCatalog;
    if (!cat || typeof cat.createDatabaseAndUse !== 'function') { setHomeDbError('The File library is not available.'); return; }
    const clean = String(name == null ? '' : name).trim();
    const inp = $('fc-home-db-name');
    if (!clean) { setHomeDbError('Type a name for the new database.'); if (inp) inp.focus(); return; }
    if (state.homeDbBusy) return;
    state.homeDbBusy = true; renderHomeDb();
    try {
      const out = await cat.createDatabaseAndUse(clean);
      if (inp) inp.value = '';
      await refreshDbBar();
      toast('Created and using database "' + ((out && out.name) || clean) + '". It starts empty.' + (out && out.note ? ' ' + out.note : ''));
      if (typeof cat.landContent === 'function') cat.landContent();
      openLibraryScreen();
    } catch (e) {
      setHomeDbError('Could not make database: ' + ((e && e.message) || e));
    } finally { state.homeDbBusy = false; renderHomeDb(); }
  }
  /* Show the File library screen (same view as the Library button) without changing the database. */
  function openLibraryScreen() {
    document.body.classList.add('lib-mode');
    $('fc-empty').hidden = true;
    $('fc-app').hidden = true;
    const lib = $('fc-library');
    if (lib) lib.hidden = false;
    window.dispatchEvent(new CustomEvent('fc-library-open'));
  }
  async function collectNodeEntries(node, prefix, out) {
    await loadFolderNode(node);
    if (node.error) { out.errors.push(node.error); return; }
    for (const d of node.dirs) {
      const rel = prefix ? prefix + '/' + d.name : d.name;
      out.dirs.push(rel);
      await collectNodeEntries(d, rel, out);
    }
    for (const f of node.files) {
      if (!f.file) continue;
      const rel = prefix ? prefix + '/' + f.name : f.name;
      out.files.push({ file: f.file, rel });
      if (state.dbAdding && out.files.length % 25 === 0) { state.dbAdding.done = out.files.length; renderDbBar(); }
    }
  }
  function dbTargetFromList(dbs, slug) {
    if (!dbs) return null;
    const hit = (dbs.databases || []).find((d) => d.slug === slug);
    if (hit) return { slug: hit.slug, name: hit.name || hit.slug };
    const cur = dbs.current || {};
    if (cur.slug === slug) return { slug: cur.slug, name: cur.name || cur.slug };
    return null;
  }
  async function putTreeItemsInDb(items, target) {
    const cat = window.FileCraftCatalog;
    if (!cat || typeof cat.addFolderToDb !== 'function') { toast('The File library is not available.'); return false; }
    if (state.dbAdding) { toast('Wait for the current add to finish.'); return false; }
    if (!target || !target.slug) { toast('Pick a database.'); return false; }
    const jobs = [];
    for (const it of items || []) {
      if (it.kind === 'root') {
        if (it.entry.type === 'folder') jobs.push({ kind: 'tree', item: it, name: it.entry.name });
        else jobs.push({ kind: 'file', item: it, name: it.entry.name, entry: it.entry });
      } else if (it.kind === 'folder') jobs.push({ kind: 'node', item: it, name: it.node.name });
      else if (it.kind === 'file') jobs.push({ kind: 'leaf', item: it, name: it.fileRec.name });
    }
    if (!jobs.length) return false;
    const dbName = target.name || 'database';
    const label = jobs.length === 1 ? jobs[0].name : jobs.length + ' items';
    state.dbAdding = { name: label, dbName, done: 0, total: 0, phase: 'reading' };
    renderDbBar();
    const a0 = activeEntry(); if (a0 && a0.type === 'folder') renderMain();
    let addedJobs = 0, addedFiles = 0;
    const failed = [];
    for (const job of jobs) {
      try {
        let entries;
        if (job.kind === 'file') {
          if (!job.entry.file) throw new Error('The file cannot be read.');
          entries = { files: [{ file: job.entry.file, rel: job.entry.name }], dirs: [], errors: [] };
        } else if (job.kind === 'leaf') {
          if (!job.item.fileRec.file) throw new Error('The file cannot be read.');
          entries = { files: [{ file: job.item.fileRec.file, rel: job.item.fileRec.name }], dirs: [], errors: [] };
        } else {
          entries = { files: [], dirs: [], errors: [] };
          const node = job.kind === 'tree' ? job.item.entry.node : job.item.node;
          state.dbAdding.name = job.name; state.dbAdding.phase = 'reading'; state.dbAdding.done = 0; state.dbAdding.total = 0;
          renderDbBar();
          await collectNodeEntries(node, '', entries);
          if (!entries.files.length && !entries.dirs.length) {
            if (entries.errors.length) throw new Error(entries.errors[0]);
            failed.push(job.name + ': the folder is empty.');
            continue;
          }
        }
        /* Putting an item in again replaces its stored copy, so that copy does not count as a duplicate. */
        const owner = job.item.entry;
        const stored = job.kind === 'tree' || job.kind === 'file' ? savedList(owner)
          : job.kind === 'node' ? (job.item.node.relPath ? mapSavedList(owner.savedPaths && owner.savedPaths.get(job.item.node.relPath)) : savedList(owner))
            : mapSavedList(owner.savedFiles && owner.savedFiles.get((job.item.node.relPath ? job.item.node.relPath + '/' : '') + job.item.fileRec.name));
        const replaced = stored.find((r) => r.slug === target.slug);
        const res = await cat.addFolderToDb(target.slug, job.name, entries, {
          replaceLibId: replaced ? replaced.libId : 0,
          onProgress: (p) => {
            if (!state.dbAdding || !p) return;
            if (p.phase) state.dbAdding.phase = p.phase;
            if (p.total) state.dbAdding.total = p.total;
            if (p.done != null) state.dbAdding.done = p.done;
            renderDbBar();
          },
        });
        if (res && res.library) {
          addedJobs++;
          addedFiles += Number(res.library.fileCount || 0);
          const entry = job.item.entry;
          const rec = putSavedRecord(target, dbName, res);
          const oldFor = (val) => mapSavedList(val).find((r) => ((rec.slug && r.slug === rec.slug) || (!rec.slug && r.name === rec.name)) && r.libId && r.libId !== rec.libId) || null;
          let oldCopy = null;
          if (job.kind === 'tree' || job.kind === 'file') {
            oldCopy = oldFor(savedList(entry));
            entry.savedIn = withSavedRec(savedList(entry), rec); syncLegacySaved(entry);
          } else if (job.kind === 'node') {
            if (!job.item.node.relPath) {
              oldCopy = oldFor(savedList(entry));
              entry.savedIn = withSavedRec(savedList(entry), rec); syncLegacySaved(entry);
            } else {
              if (!entry.savedPaths) entry.savedPaths = new Map();
              const rel = job.item.node.relPath;
              oldCopy = oldFor(entry.savedPaths.get(rel));
              entry.savedPaths.set(rel, withSavedRec(entry.savedPaths.get(rel), rec));
            }
          } else if (job.kind === 'leaf') {
            const rel = (job.item.node.relPath ? job.item.node.relPath + '/' : '') + job.item.fileRec.name;
            if (!entry.savedFiles) entry.savedFiles = new Map();
            oldCopy = oldFor(entry.savedFiles.get(rel));
            entry.savedFiles.set(rel, withSavedRec(entry.savedFiles.get(rel), rec));
          }
          persistEntry(entry);
          if (oldCopy) dropOldCopy(cat, oldCopy);
        }
      } catch (e) {
        failed.push(job.name + ': ' + ((e && e.message) || e));
      }
    }
    state.dbAdding = null;
    if (state.lib && state.lib.slug === target.slug) { try { await refreshDbBar(); } catch (e) { renderDbBar(); } }
    else renderDbBar();
    const a = activeEntry(); if (a && a.type === 'folder') renderMain();
    renderSidebar();
    if (addedJobs) {
      toast('Put ' + addedJobs + ' item' + (addedJobs === 1 ? '' : 's') + ' in database "' + dbName + '" (' + addedFiles.toLocaleString('en-US') + ' file' + (addedFiles === 1 ? '' : 's') + ').' + (failed.length ? ' ' + failed.length + ' could not be added.' : ''));
    } else if (failed.length) {
      toast('Could not put items in database "' + dbName + '": ' + failed[0]);
    }
    return addedJobs > 0;
  }
  /* ---------- what-is-where: remove a stored copy or delete everywhere ---------- */
  function putSavedRecord(target, dbName, res) {
    const lib = (res && res.library) || {};
    const slug = target.slug || (res && res.summary && res.summary.slug) || '';
    const name = target.name || dbName || slug;
    return { slug, name, libId: Number(lib.id) || 0 };
  }
  function dropOldCopy(cat, rec) {
    if (!rec || !rec.libId || !rec.slug) return;
    if (!cat || typeof cat.removeStoredCopy !== 'function') return;
    Promise.resolve(cat.removeStoredCopy(rec.slug, rec.libId)).catch(() => {});
  }
  function clearItemSaved(it, slug, name) {
    if (it.kind === 'root') {
      it.entry.savedIn = withoutSavedDb(savedList(it.entry), slug, name);
      syncLegacySaved(it.entry);
      persistEntry(it.entry);
    } else if (it.kind === 'folder') {
      const rel = it.node.relPath;
      if (!it.entry.savedPaths) return;
      const kept = withoutSavedDb(it.entry.savedPaths.get(rel), slug, name);
      if (kept.length) it.entry.savedPaths.set(rel, kept); else it.entry.savedPaths.delete(rel);
      persistEntry(it.entry);
    } else if (it.kind === 'file') {
      const rel = (it.node.relPath ? it.node.relPath + '/' : '') + it.fileRec.name;
      if (!it.entry.savedFiles) return;
      const kept = withoutSavedDb(it.entry.savedFiles.get(rel), slug, name);
      if (kept.length) it.entry.savedFiles.set(rel, kept); else it.entry.savedFiles.delete(rel);
      persistEntry(it.entry);
    }
  }
  async function removeStoredFromDb(items, slug, name) {
    if (state.dbAdding) { toast('Wait for the current add or remove to finish.'); return; }
    const cat = window.FileCraftCatalog;
    if (!cat || typeof cat.removeStoredRecord !== 'function') { toast('The File library is not available.'); return; }
    const targets = [];
    for (const it of items || []) {
      const src = itemSourceName(it);
      for (const rec of itemSavedRecs(it)) {
        if ((slug && rec.slug === slug) || (name && rec.name === name)) targets.push({ it, rec, src });
      }
    }
    if (!targets.length) { toast('No stored copy in "' + name + '".'); return; }
    state.dbAdding = { name: 'Removing from "' + name + '"', dbName: name, done: 0, total: 0, phase: 'saving' };
    renderDbBar();
    let removed = 0, gone = 0; const failed = [];
    try {
      for (const t of targets) {
        try {
          await cat.removeStoredRecord(t.rec.slug || slug, t.rec.name || name, t.rec.libId || 0, t.src);
          removed++;
          clearItemSaved(t.it, t.rec.slug || slug, t.rec.name || name);
        } catch (e) {
          const msg = String((e && e.message) || e);
          /* A copy that is already gone (deleted in the File library or an old record without a source): clear the chip. Other errors keep it for a retry. */
          if (/not in "|not found/i.test(msg)) { gone++; clearItemSaved(t.it, t.rec.slug || slug, t.rec.name || name); }
          else failed.push(msg);
        }
      }
    } finally {
      state.dbAdding = null;
      try { await refreshDbBar(); } catch (e) { renderDbBar(); }
    }
    renderSidebar();
    const cur = activeEntry(); if (cur && cur.type === 'folder') renderMain();
    const again = gone ? ' ' + gone + ' stored cop' + (gone === 1 ? 'y was' : 'ies were') + ' already gone.' : '';
    const bad = failed.length ? ' ' + failed.length + ' could not be removed: ' + failed[0] : '';
    if (removed) toast('Removed ' + removed + ' stored cop' + (removed === 1 ? 'y' : 'ies') + ' from "' + name + '".' + again + bad);
    else if (gone) toast('The stored copy is not in "' + name + '" now.' + bad);
    else if (failed.length) toast('Could not remove from "' + name + '": ' + failed[0]);
    else toast('Nothing removed from "' + name + '".');
  }
  async function deleteEverywhere(items) {
    if (state.dbAdding) { toast('Wait for the current add or remove to finish.'); return; }
    const roots = (items || []).filter((it) => it.kind === 'root');
    const inDbs = ctxSavedDbs(items);
    if (!roots.length && !inDbs.length) { toast('Nothing to delete.'); return; }
    const bits = [];
    if (roots.length) bits.push((roots.length === 1 ? '"' + roots[0].entry.name + '"' : roots.length + ' items') + ' will be removed from Case files.');
    if (inDbs.length) bits.push('Stored copies are deleted from ' + inDbs.map((d) => '"' + d.name + '"').join(', ') + '.');
    bits.push('Files and folders on disk do not change. This cannot be undone.');
    if (!window.confirm('Delete everywhere? ' + bits.join(' '))) return;
    const cat = window.FileCraftCatalog;
    state.dbAdding = { name: 'Deleting everywhere', dbName: 'everywhere', done: 0, total: 0, phase: 'saving' };
    renderDbBar();
    let removed = 0, gone = 0; const failed = [];
    try {
      if (cat && typeof cat.removeStoredRecord === 'function') {
        for (const it of items || []) {
          const src = itemSourceName(it);
          for (const rec of itemSavedRecs(it)) {
            try { await cat.removeStoredRecord(rec.slug, rec.name, rec.libId || 0, src); removed++; clearItemSaved(it, rec.slug, rec.name); }
            catch (e) {
              const msg = String((e && e.message) || e);
              if (/not in "|not found/i.test(msg)) { gone++; clearItemSaved(it, rec.slug, rec.name); }
              else failed.push(msg);
            }
          }
        }
      } else if (inDbs.length) {
        failed.push('The File library is not available.');
      }
      for (const it of roots) { if (it.entry && !it.entry.hidden) removeEntry(it.entry.id); }
      for (const it of (items || [])) {
        if (it.kind === 'folder' && it.entry.savedPaths) it.entry.savedPaths.delete(it.node.relPath);
        if (it.kind === 'file' && it.entry.savedFiles) it.entry.savedFiles.delete((it.node.relPath ? it.node.relPath + '/' : '') + it.fileRec.name);
      }
    } finally {
      state.dbAdding = null;
      try { await refreshDbBar(); } catch (e) { renderDbBar(); }
    }
    renderSidebar();
    const cur = activeEntry(); if (cur && cur.type === 'folder') renderMain();
    const parts = [];
    if (roots.length) parts.push('removed ' + roots.length + ' from Case files');
    if (removed) parts.push('deleted ' + removed + ' stored cop' + (removed === 1 ? 'y' : 'ies'));
    if (gone) parts.push(gone + ' stored cop' + (gone === 1 ? 'y was' : 'ies were') + ' already gone');
    if (failed.length) parts.push(failed.length + ' stored cop' + (failed.length === 1 ? 'y' : 'ies') + ' not deleted: ' + String(failed[0]).replace(/\.$/, ''));
    toast('Deleted everywhere: ' + (parts.join(', ') || 'nothing') + '.');
  }
  function runCtxAction(a, btn) {
    const info = state.ctx;
    if (a === 'ctx-clear-sel') { hideTreeCtx(); state.sel.clear(); state.selAnchor = ''; renderSidebar(); return; }
    if (a === 'ctx-archive') { hideTreeCtx(); addSelectionToArchive(); return; }
    if (a === 'ctx-library') {
      hideTreeCtx();
      if (info && info.kind === 'tree') window.FileCraftLibrary.assign(info.items, loadFolderNode, state.entries, btn.dataset.shelf);
      return;
    }
    if (a === 'ctx-remove') {
      hideTreeCtx();
      if (!info || info.kind !== 'tree') return;
      const ids = info.items.filter((it) => it.kind === 'root').map((it) => it.entry.id);
      for (const id of ids) removeEntry(id);
      return;
    }
    if (a === 'ctx-put') {
      const slug = btn.dataset.slug || '';
      hideTreeCtx();
      if (!info || info.kind !== 'tree') return;
      putTreeItemsInDb(info.items, dbTargetFromList(info.dbs, slug));
      return;
    }
    if (a === 'ctx-unput') {
      const slug = btn.dataset.slug || '';
      const name = btn.dataset.name || '';
      hideTreeCtx();
      if (!info || info.kind !== 'tree') return;
      removeStoredFromDb(info.items, slug, name);
      return;
    }
    if (a === 'ctx-delete-everywhere') {
      hideTreeCtx();
      if (!info || info.kind !== 'tree') return;
      deleteEverywhere(info.items);
      return;
    }
    if (a === 'ctx-new-put') {
      hideTreeCtx();
      if (!info || info.kind !== 'tree') return;
      const raw = window.prompt('Name for the new database:', '');
      if (raw == null) return;
      const name = String(raw).trim();
      if (!name) { toast('Type a name for the new database.'); return; }
      (async () => {
        try {
          const db = await window.FileCraftCatalog.createDatabaseAndUse(name);
          await refreshDbBar();
          const ok = await putTreeItemsInDb(info.items, { slug: db.slug, name: db.name });
          if (ok) toast('Created and using database "' + db.name + '". Items put in it.');
        } catch (e) { toast('Could not make database: ' + ((e && e.message) || e)); }
      })();
      return;
    }
  }
  async function runDbAdd(displayName, entries, handle) {
    const cat = window.FileCraftCatalog;
    if (!cat) { toast('The File library is not available.'); return null; }
    const target = state.lib || {};
    state.dbAdding = { name: displayName || 'Folder', dbName: target.name || 'the database', done: 0, total: entries && entries.files ? entries.files.length : 0, phase: 'saving' };
    renderDbBar();
    if (activeEntry() && activeEntry().type === 'folder') renderMain();
    const opts = {
      onProgress: (p) => {
        if (!state.dbAdding || !p) return;
        if (p.phase) state.dbAdding.phase = p.phase;
        if (p.total) state.dbAdding.total = p.total;
        if (p.done != null) state.dbAdding.done = p.done;
        renderDbBar();
      },
    };
    let result;
    try {
      result = handle ? await cat.addFolderHandleToCurrentDb(handle, opts) : await cat.addFolderToCurrentDb(displayName, entries, opts);
    } catch (e) {
      state.dbAdding = null;
      renderDbBar();
      const a = activeEntry();
      if (a && a.type === 'folder') renderMain();
      toast('Could not add the folder to the database: ' + ((e && e.message) || e));
      return null;
    }
    state.dbAdding = null;
    if (result && result.summary) state.lib = result.summary;
    renderDbBar();
    const cur = activeEntry();
    if (cur && cur.type === 'folder') renderMain();
    const lib = result && result.library;
    if (lib) {
      const s = result.summary || {};
      const n = Number(lib.fileCount || 0);
      toast('Added "' + lib.name + '" to database "' + (s.name || result.database || 'the database') + '" (' + n.toLocaleString('en-US') + (n === 1 ? ' file' : ' files') + '). Open the File library to search it.');
    }
    return result;
  }
  async function addCaseFolderToDb(entryId, relPath) {
    if (state.dbAdding) { toast('Wait for the folder add to finish.'); return; }
    const folderEntry = state.entries.find((e) => e.id === entryId && e.type === 'folder');
    if (!folderEntry) return;
    const node = findFolderNode(folderEntry.node, relPath || '') || folderEntry.node;
    const name = node.name || folderEntry.name;
    state.dbAdding = { name, dbName: (state.lib && state.lib.name) || 'the database', done: 0, total: 0, phase: 'reading' };
    renderDbBar();
    if (activeEntry() && activeEntry().type === 'folder') renderMain();
    const entries = { files: [], dirs: [], errors: [] };
    try { await collectNodeEntries(node, '', entries); }
    catch (e) {
      state.dbAdding = null; renderDbBar();
      const a = activeEntry(); if (a && a.type === 'folder') renderMain();
      toast('Could not read the folder: ' + ((e && e.message) || e));
      return;
    }
    const skipped = entries.errors.length;
    if (!entries.files.length && !entries.dirs.length) {
      state.dbAdding = null; renderDbBar();
      const a = activeEntry(); if (a && a.type === 'folder') renderMain();
      toast(skipped ? 'Could not read files in that folder.' : 'That folder has no files to add.');
      return;
    }
    const res = await runDbAdd(name, entries, null);
    if (res && res.library) {
      const dbName = (res.summary && res.summary.name) || res.database || ((state.lib && state.lib.name) || 'database');
      const rec = putSavedRecord({ slug: (res.summary && res.summary.slug) || (state.lib && state.lib.slug) || '', name: dbName }, dbName, res);
      const oldFor = (val) => mapSavedList(val).find((r) => ((rec.slug && r.slug === rec.slug) || (!rec.slug && r.name === rec.name)) && r.libId && r.libId !== rec.libId) || null;
      let oldCopy = null;
      if (!node.relPath) {
        oldCopy = oldFor(savedList(folderEntry));
        folderEntry.savedIn = withSavedRec(savedList(folderEntry), rec); syncLegacySaved(folderEntry);
      } else {
        if (!folderEntry.savedPaths) folderEntry.savedPaths = new Map();
        oldCopy = oldFor(folderEntry.savedPaths.get(node.relPath));
        folderEntry.savedPaths.set(node.relPath, withSavedRec(folderEntry.savedPaths.get(node.relPath), rec));
      }
      persistEntry(folderEntry);
      if (oldCopy) dropOldCopy(window.FileCraftCatalog, oldCopy);
      const curEntry = activeEntry(); if (curEntry && curEntry.type === 'folder') renderMain();
      renderSidebar();
    }
    if (skipped) toast('Added the files that could be read. ' + skipped + ' folder' + (skipped === 1 ? '' : 's') + ' could not be read.');
  }
  /* ---------- render ---------- */
  function leaveLibrary() {
    document.body.classList.remove('lib-mode');
    const lib = $('fc-library');
    if (lib) lib.hidden = true;
    const tm = $('fc-lib-textmodal');
    if (tm) tm.hidden = true;
  }
  function goHome() {
    hideTreeCtx();
    closeDialog();
    leaveLibrary();
    state.home = true;
    state.explorerOpen = false;
    state.ctx = null;
    render();
    try { window.scrollTo({ top: 0 }); } catch (e) { /* ignore */ }
    refreshDbBar();
  }
  /* Explorer page: the Case files list and the report beside it. It opens also when there are no case files yet. */
  function goExplorer() {
    hideTreeCtx();
    closeDialog();
    leaveLibrary();
    state.home = false;
    state.explorerOpen = true;
    state.ctx = null;
    render();
    try { window.scrollTo({ top: 0 }); } catch (e) { /* ignore */ }
    refreshDbBar();
  }
  function render() {
    if (Counts) Counts.bump();
    const has = state.entries.length > 0;
    const home = Boolean(state.home);
    const libOpen = document.body.classList.contains('lib-mode');
    /* The workspace shows when there are case files, or on the Explorer page (also with no files yet). */
    const showApp = !home && !libOpen && (has || Boolean(state.explorerOpen));
    $('fc-app').hidden = !showApp;
    $('fc-empty').hidden = showApp || libOpen;
    const back = $('fc-empty-back');
    if (back) {
      const n = state.entries.filter((e) => !e.hidden).length;
      back.hidden = !(home && has);
      if (home && has) back.textContent = 'Case files (' + n + ')';
    }
    if (!showApp) return;
    renderSidebar();
    const expEmpty = $('fc-exp-empty');
    if (expEmpty) expEmpty.hidden = has;
    const tabs = document.querySelector('#fc-main .fc-tabs');
    if (tabs) tabs.hidden = !has;
    const verdict = $('fc-verdict');
    if (verdict) verdict.hidden = !has;
    const panel = $('fc-panel');
    if (panel) panel.hidden = !has;
    if (!has) { state.active = null; window.dispatchEvent(new Event('fc-selection')); return; }
    if (!activeEntry()) state.active = state.entries[0].id;
    renderMain();
  }
  /* What is highlighted in the file list, for the Library view beside it. */
  window.FileCraftSelection = () => {
    const entry = activeEntry();
    if (!entry || state.home) return null;
    if (entry.type !== 'folder') return entry.file ? { key: 'f' + entry.id, name: entry.file.name, size: entry.size, file: entry.file } : null;
    const node = findFolderNode(entry.node, entry.openPath) || entry.node;
    const open = (target) => { entry.openPath = target.relPath; state.active = entry.id; expandTreePath(entry, entry.openPath); render(); };
    return {
      key: 'd' + entry.id + '/' + node.relPath, node, load: loadFolderNode, open,
      name: node === entry.node ? entry.name : node.name,
      up: node !== entry.node && node.parent ? () => open(node.parent) : null,
    };
  };
  window.addEventListener('fc-lib-hidden', () => { if (!state.home && activeEntry()) renderMain(); });

  function renderMain() {
    const entry = activeEntry();
    if (!entry) return;
    queueMicrotask(() => window.dispatchEvent(new Event('fc-selection')));
    const token = ++state.renderToken;
    const tabs = document.querySelector('.fc-tabs');
    const mainEl = document.querySelector('.fc-main');
    if (entry.type === 'folder') {
      if (tabs) tabs.hidden = true;
      if (mainEl) mainEl.classList.remove('preview-on');
      const node = findFolderNode(entry.node, entry.openPath) || entry.node;
      $('fc-verdict').innerHTML = folderVerdictHTML(entry, node);
      const panel = $('fc-panel');
      panel.innerHTML = folderPanelHTML(entry, node);
      panel.scrollTop = 0;
      hydrateCovers($('fc-verdict')); hydrateCovers(panel);
      ensureFolderTags(entry, node);
      if (!node.loaded) {
        /* The Library view may already be reading it: the same promise is returned. */
        loadFolderNode(node).then(() => {
          /* Always refresh the tree row: the user may have opened another item while this folder was loading. */
          renderSidebar();
          const cur = activeEntry();
          if (cur && cur.type === 'folder' && cur.id === entry.id && (cur.openPath || '') === node.relPath) renderMain();
        });
      }
      return;
    }
    if (tabs) tabs.hidden = false;
    const readTab = $('fc-tab-read');
    if (readTab) readTab.hidden = !(entry.file && window.FileCraftLibrary && window.FileCraftLibrary.canRead(entry.file.name));
    noteHistoryView(entry);
    const previewOn = state.tab === 'preview';
    if (mainEl) mainEl.classList.toggle('preview-on', previewOn);
    $('fc-verdict').innerHTML = verdictHTML(entry);
    document.querySelectorAll('.fc-tab').forEach((b) => {
      const on = b.dataset.tab === state.tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const panel = $('fc-panel');
    midiStop();
    panel.innerHTML = '';
    if (state.tab === 'overview') panel.innerHTML = overviewHTML(entry);
    else if (state.tab === 'convert') panel.innerHTML = convertHTML(entry);
    else if (state.tab === 'hex') panel.innerHTML = hexHTML(entry);
    else {
      panel.innerHTML = previewShellHTML(entry) + (viewerKind(entry) === 'zip' ? '' : previewFooterHTML(entry));
      const scrollPreview = () => {
        if (window.innerWidth > 920) return;
        const m = document.querySelector('.fc-main');
        if (m && m.scrollIntoView) m.scrollIntoView({ block: 'start' });
      };
      if (window.innerWidth <= 920) scrollPreview();
      else if (window.scrollY) window.scrollTo(0, 0);
      Promise.resolve(mountPreview(entry, token)).then(() => { if (token === state.renderToken) scrollPreview(); });
    }
    panel.scrollTop = 0;
    hydrateCovers($('fc-verdict')); hydrateCovers(panel);
  }

  /* ---------- sample files ---------- */
  function drawPng(w, h, bg1, bg2) {
    return new Promise((resolve, reject) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, bg1); g.addColorStop(1, bg2);
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.fillStyle = 'rgba(255,255,255,0.85)'; x.beginPath(); x.arc(w * 0.76, h * 0.28, Math.min(w, h) * 0.11, 0, Math.PI * 2); x.fill();
      x.fillStyle = 'rgba(0,0,0,0.25)'; x.beginPath(); x.moveTo(0, h); x.lineTo(w * 0.28, h * 0.52); x.lineTo(w * 0.55, h * 0.82); x.lineTo(w * 0.78, h * 0.6); x.lineTo(w, h * 0.85); x.lineTo(w, h); x.closePath(); x.fill();
      c.toBlob((blob) => { if (!blob) return reject(new Error('canvas failed')); blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject); }, 'image/png');
    });
  }
  function samplePdf() {
    const lines = [['FileCraft sample invoice', 20, 720], ['Invoice 2026-0042 · 29 December 2026', 11, 690], ['Paper, 12 reams ............ $48.00', 12, 640], ['Ink, 4 bottles .............. $36.00', 12, 620], ['Total ....................... $84.00', 12, 590], ['This small PDF was made in the browser as a sample file.', 10, 540]];
    let content = '';
    for (const [t, size, y] of lines) content += 'BT /F1 ' + size + ' Tf 72 ' + y + ' Td (' + t.replace(/[\\()]/g, '\\$&') + ') Tj ET\n';
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream',
    ];
    let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    const offs = [];
    objs.forEach((o, i) => { offs.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
    const xref = pdf.length;
    pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    for (const o of offs) pdf += ('0000000000' + o).slice(-10) + ' 00000 n \n';
    pdf += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    const out = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) out[i] = pdf.charCodeAt(i) & 255;
    return out;
  }
  function sampleDocx() {
    const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const p = (t, style) => '<w:p>' + (style ? '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' : '') + '<w:r><w:t>' + t + '</w:t></w:r></w:p>';
    const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ' + w + '><w:body>' +
      p('FileCraft sample letter', 'Heading1') +
      p('Dear reader, this small Word file was built inside the browser to show the document reader.') +
      p('It carries a heading, two paragraphs and a short list:') +
      '<w:p><w:r><w:t>Open any file</w:t></w:r></w:p><w:p><w:r><w:t>See what it really is</w:t></w:r></w:p><w:p><w:r><w:t>Convert it to a usable copy</w:t></w:r></w:p>' +
      p('Regards, FileCraft') + '</w:body></w:document>';
    const files = [
      { name: '[Content_Types].xml', data: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>') },
      { name: '_rels/.rels', data: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>') },
      { name: 'word/document.xml', data: enc(doc) },
    ];
    return Zip.make(files);
  }
  async function makeSamples() {
    const files = [];
    files.push(new File([await drawPng(480, 300, '#2563eb', '#bfdbfe')], 'holiday-photo.png', { type: 'image/png', lastModified: Date.now() }));
    files.push(new File(['FileCraft garden notes\n\n1. Water the tomatoes every second morning.\n2. Move the basil out of the full sun at noon.\n3. Order more compost before the weekend.\n\nThis file was written for the sample set.\n'], 'garden-notes.txt', { type: 'text/plain' }));
    files.push(new File(['Name,Type,Depth cm,Season\nBasil,Herb,1,Spring\nTomato,Vegetable,3,Spring\nCarrot,Root,2,Summer\nLettuce,Leaf,0.5,Autumn\n'], 'seed-list.csv', { type: 'text/csv' }));
    files.push(new File([JSON.stringify({ name: 'Home library', shelves: [{ name: 'Fiction', books: 148 }, { name: 'History', books: 61 }, { name: 'Science', books: 87 }], updated: '2026-12-29' }, null, 2)], 'library.json', { type: 'application/json' }));
    files.push(new File([await drawPng(140, 100, '#d97706', '#fde68a')], 'mystery.jpg', { type: 'image/jpeg' }));
    files.push(new File([await sampleDocx()], 'sample-letter.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    files.push(new File([samplePdf()], 'sample-invoice.pdf', { type: 'application/pdf' }));
    files.push(new File([await Zip.make([{ name: 'notes.txt', data: enc('Old records box 3\n\n- lamp\n- radio\n- photo album\n') }, { name: 'list.csv', data: enc('Item,Box,Year\nLamp,3,1978\nRadio,3,1981\nAlbum,3,1969\n') }])], 'old-records.zip', { type: 'application/zip' }));
    return files;
  }
  async function addSamples() {
    if (state.busy) return;
    state.busy = true;
    $('fc-sample').disabled = true;
    try { await addFiles(await makeSamples()); }
    catch (e) { toast('Could not make the sample files: ' + (e.message || e)); }
    finally { state.busy = false; $('fc-sample').disabled = false; }
  }

  /* ---------- events ---------- */
  function clearAll() {
    const roots = state.entries.filter((e) => !e.hidden);
    if (!roots.length) return;
    const temps = tempEntries().length;
    const saved = roots.length - temps;
    if (!window.confirm('Clear all case files? ' + (temps ? temps + ' temp item' + (temps === 1 ? ' is' : 's are') + ' kept in this browser only and will be removed. ' : '') + (saved ? saved + ' item' + (saved === 1 ? ' has' : 's have') + ' a copy in a database; that copy stays. ' : '') + 'Files and folders on disk do not change.')) return;
    hideTreeCtx();
    state.sel.clear(); state.selAnchor = '';
    for (const rec of state.pdf.values()) { try { rec.doc.destroy(); } catch (e) { /* ignore */ } }
    state.pdf.clear();
    for (const url of state.urls) { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }
    state.urls = [];
    state.entries = [];
    state.active = null;
    state.tab = 'overview';
    state.expanded = new Set();
    state.treeQ = ''; state.treeType = ''; state.treeBusy = false; state.treeToken++;
    state.treeKinds.clear(); state.treeLangs.clear(); state.treeReads.clear();
    if ($('fc-tree-q')) $('fc-tree-q').value = '';
    if ($('fc-tree-type')) $('fc-tree-type').value = '';
    syncTreeFlagBoxes();
    const mainEl = document.querySelector('.fc-main');
    if (mainEl) mainEl.classList.remove('preview-on');
    state.docs.clear();
    state.lastConv = {};
    const cat = window.FileCraftCatalog;
    if (cat && typeof cat.tempClear === 'function') Promise.resolve(cat.tempClear()).catch(() => {});
    render();
  }
  function removeEntry(id) {
    const target = state.entries.find((e) => e.id === id);
    if (!target) return;
    if (target.tempKey) {
      const cat = window.FileCraftCatalog;
      const key = target.tempKey;
      target.tempKey = '';
      if (cat && typeof cat.tempDelete === 'function') Promise.resolve(cat.tempDelete(key)).catch(() => {});
    } else target.tempRemoved = true;
    for (const k of Array.from(state.sel)) if (k === keyRoot(id) || k.indexOf('f|' + id + '|') === 0 || k.indexOf('x|' + id + '|') === 0) state.sel.delete(k);
    const removeIds = new Set([id]);
    if (target.type === 'folder') {
      const prefix = target.node.path + '/';
      for (const e of state.entries) if (e.hidden && e.sourceFile && e.sourceFile.path && e.sourceFile.path.indexOf(prefix) === 0) removeIds.add(e.id);
    }
    for (const rid of removeIds) {
      const rec = state.pdf.get(rid);
      if (rec) { try { rec.doc.destroy(); } catch (e) { /* ignore */ } state.pdf.delete(rid); }
    }
    const wasActive = removeIds.has(state.active);
    state.entries = state.entries.filter((e) => !removeIds.has(e.id));
    for (const key of [...state.expanded]) if (key.indexOf('f|' + id + '|') === 0) state.expanded.delete(key);
    if (wasActive) {
      const first = state.entries.find((e) => !e.hidden);
      state.active = first ? first.id : null;
      const ae = activeEntry();
      if (ae && ae.type !== 'folder') state.tab = defaultTabFor(ae);
    }
    render();
  }
  /* ---------- extension list ---------- */
  const Types = (typeof window !== 'undefined' && window.FileCraftTypes) ? window.FileCraftTypes : null;
  const TestFiles = (typeof window !== 'undefined' && window.FileCraftTestFiles) ? window.FileCraftTestFiles : null;
  const HOW_LABEL = { bytes: 'Found from bytes', text: 'Found from text', alias: 'Alias of', name: 'Name only' };
  const TYPES_ABOUT = {
    supported: '<article class="fc-tacard ok"><h3>✓ Supported extensions</h3>' +
      '<p><b>What this section is for:</b> These types are found from the file itself. FileCraft reads the bytes (a signature or the file structure) or the readable text, then checks the file name. Each one has a made test file in the automated tests.</p>' +
      '<p>Each row shows how FileCraft finds the type, what it does with the file (view → convert), and, where known, apps that open it. Use <b>Test file</b> on a row to make one small valid test file for that type, or <b>Make test files (682)</b> above to make one for every extension: 610 test files for supported types and 72 name-only samples. Both add the files to Case files (Temp, this browser only) and do not change files on disk.</p></article>',
    unsupported: '<article class="fc-tacard warn"><h3>— Unsupported extensions</h3>' +
      '<p><b>What this section is for:</b> These types are known by name only. FileCraft has no byte check for them yet. For these files it says "Only the name says …" and marks them <b>Name only</b>; the bytes are not proof.</p>' +
      '<p><b>Each name-only row has a Sample button.</b> It makes a small sample file and adds it to Case files. FileCraft still marks it <b>Name only</b> (the name is the only clue), so you can test that path and open the file in apps that support the type.</p>' +
      '<p><b>This is the to-do list.</b> Each row shows apps that open the file and the next step to add a real check. When a check is added and passes, the row moves to Supported.</p></article>',
  };
  function openTypes() {
    const m = $('fc-types'); if (!m) return;
    m.hidden = false;
    renderTypes();
    const s = $('fc-types-search'); if (s) setTimeout(() => { try { s.focus(); } catch (e) { /* ignore */ } }, 30);
  }
  function closeTypes() { const m = $('fc-types'); if (m) m.hidden = true; }
  function renderTypes() {
    const list = $('fc-types-list'); if (!list) return;
    const all = Types ? Types.types : [];
    const q = (state.types.q || '').trim().toLowerCase();
    const st = ['all', 'supported', 'unsupported'].includes(state.types.state) ? state.types.state : 'all';
    const grp = state.types.group;
    const c = Types ? Types.counts() : { total: all.length, checked: 0, name: 0 };
    const setCount = (id, n) => { const el = $(id); if (el) el.textContent = String(n); };
    setCount('fc-tsw-all', c.total); setCount('fc-tsw-sup', c.checked); setCount('fc-tsw-uns', c.name);
    const mkAll = $('fc-types-make-all');
    if (mkAll) mkAll.textContent = 'Make test files (' + c.total + ')';
    const canMakeAll = !!(TestFiles && Types && TestFiles.count(all) > 0);
    if (mkAll) mkAll.disabled = !!state.busy || !canMakeAll;
    document.querySelectorAll('[data-action="types-state"]').forEach((b) => {
      const on = b.dataset.state === st;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const rows = all.filter((t) => {
      if (grp !== 'all' && t.group !== grp) return false;
      if (st === 'supported' && !t.v) return false;
      if (st === 'unsupported' && t.v) return false;
      if (!q) return true;
      return ('.' + t.ext + ' ' + t.name + ' ' + t.mime + ' ' + t.group + ' ' + (t.aliasOf ? '.' + t.aliasOf : '') + ' ' + (t.note || '') + ' ' + (t.app || '') + ' ' + (t.todo || '')).toLowerCase().indexOf(q) >= 0;
    });
    const sub = $('fc-types-sub');
    if (sub) sub.textContent = c.total + ' extensions · ' + c.checked + ' supported · ' + c.name + ' unsupported · showing ' + rows.length;
    const about = $('fc-types-about');
    if (about) {
      about.innerHTML = st === 'supported' ? TYPES_ABOUT.supported : st === 'unsupported' ? TYPES_ABOUT.unsupported : TYPES_ABOUT.supported + TYPES_ABOUT.unsupported;
      about.dataset.mode = st === 'all' ? 'two' : 'one';
    }
    const html = [];
    let last = '';
    for (const t of rows) {
      if (grp === 'all' && t.group !== last) { last = t.group; html.push('<div class="fc-tgroup">' + esc(t.group) + '</div>'); }
      let how = HOW_LABEL[t.how] || t.how;
      if (t.aliasOf) how = 'Alias of .' + t.aliasOf;
      const info = esc(t.mime) + (t.note ? ' · ' + esc(t.note) : '');
      const tools = esc(t.pv) + (t.cv && t.cv !== '—' ? ' → ' + esc(t.cv) : ' · no conversion');
      const extra = (t.app ? '<i class="fc-tapp"><b>Apps that open it:</b> ' + esc(t.app) + '</i>' : '') + (!t.v && t.todo ? '<i class="fc-todo"><b>Next step:</b> ' + esc(t.todo) + '</i>' : '');
      const canMake = !!(TestFiles && TestFiles.has(t));
      const act = (t.v ? '<span class="fc-tyes" title="Supported: FileCraft finds this type from the bytes or text, and a made test file passes">✓ Supported</span>' : '<span class="fc-tno" title="Unsupported: name only, no byte test yet">— Unsupported</span>') +
        (canMake ? (t.how === 'name'
          ? '<button class="btn sm fc-tmake" type="button" data-action="types-make-one" data-ext="' + esc(t.ext) + '" data-how="name" title="Make a small sample file for .' + esc(t.ext) + ' (name only: FileCraft has no byte test for this type yet) and add it to Case files">Sample</button>'
          : '<button class="btn sm fc-tmake" type="button" data-action="types-make-one" data-ext="' + esc(t.ext) + '" data-how="' + esc(t.how) + '" title="Make a small valid test file for .' + esc(t.ext) + ' and add it to Case files">Test file</button>') : '');
      html.push('<div class="fc-trow' + (t.v ? ' is-on' : '') + '">' +
        '<span class="fc-text">.' + esc(t.ext) + '</span>' +
        '<span class="fc-tinfo"><b>' + esc(t.name) + '</b><i>' + info + '</i>' + extra + '</span>' +
        '<span class="fc-thow">' + esc(how) + '<i>' + (t.v ? 'FileCraft: ' : '') + tools + '</i></span>' +
        '<span class="fc-tact">' + act + '</span>' +
        '</div>');
    }
    const none = '<div class="fc-msg">No extensions match that search. ' + (st === 'supported' ? 'Press Unsupported to look at the name-only list.' : st === 'unsupported' ? 'Press Supported to look at the checked list.' : '') + '</div>';
    list.innerHTML = html.length ? html.join('') : none;
  }
  /* Make a test file or name-only sample for the given catalog entries (all entries when list is empty) and add them to Case files. */
  async function makeTypeTestFiles(entries) {
    if (state.busy) return;
    if (!TestFiles) { toast('The test file maker is not loaded. Reload the page and try again.'); return; }
    const all = Types ? Types.types : [];
    const list = (entries && entries.length ? entries : all).filter((t) => TestFiles.has(t));
    if (!list.length) { toast('No test file is available for that type.'); return; }
    const one = list.length === 1;
    const nName = list.filter((t) => t.how === 'name').length;
    const nSup = list.length - nName;
    const what = one ? (nName ? 'sample' : 'test file') : (nName && nSup ? 'test files and samples' : nName ? 'samples' : 'test files');
    state.busy = true;
    const mkAll = $('fc-types-make-all');
    const label = (text, off) => { if (mkAll) { mkAll.textContent = text; mkAll.disabled = !!off; } };
    label(one ? (nName ? 'Making the sample…' : 'Making the test file…') : (nName && nSup ? 'Making test files and samples…' : nName ? 'Making samples…' : 'Making test files…'), true);
    try {
      const files = [];
      for (let i = 0; i < list.length; i++) {
        const s = await TestFiles.build(list[i], all);
        if (!s) continue;
        files.push(new File([s.bytes], s.name, { type: s.mime || 'application/octet-stream', lastModified: Date.now() }));
        if (!one && i > 0 && i % 20 === 0) label('Making ' + what + '… ' + (i + 1) + ' of ' + list.length, true);
      }
      if (!files.length) { toast('No test file could be made.'); return; }
      closeTypes();
      leaveLibrary();
      const added = await addFiles(files, { byNameOnly: true });
      const nAdded = typeof added === 'number' ? added : files.length;
      if (!nAdded) return; /* addFiles already said the names are in Case files */
      const skipped = files.length - nAdded;
      toast(one ? 'Made ' + files[0].name + ' and added it to Case files.' : 'Made ' + nAdded + ' ' + what + ' and added them to Case files.' + (skipped ? ' ' + skipped + ' already in Case files.' : ''));
    } catch (e) {
      toast('Could not make the ' + what + ': ' + (e.message || e));
    } finally {
      state.busy = false;
      if (mkAll) mkAll.disabled = false;
      renderTypes();
    }
  }

  function onAction(btn, ev) {
    const a = btn.dataset.action;
    const entry = activeEntry();
    if (a && a.indexOf('ctx-') === 0) { runCtxAction(a, btn, ev); return; }
    if (a === 'read') {
      if (entry && entry.file) window.FileCraftLibrary.read(entry.file);
      return;
    }
    if (a === 'library-go') {
      if (entry && entry.file) window.FileCraftLibrary.openItem(entry.file.name, entry.size, btn.dataset.mode);
      return;
    }
    if (a === 'library-add') {
      const node = entry && entry.type === 'folder' ? findFolderNode(entry.node, entry.openPath) || entry.node : null;
      if (entry) window.FileCraftLibrary.assign([node && node !== entry.node ? { kind: 'folder', entry, node } : { kind: 'root', entry }], loadFolderNode, state.entries);
      return;
    }
    if (a === 'home') { goHome(); return; }
    if (a === 'home-db-use') { homeUseDb(($('fc-home-db') && $('fc-home-db').value) || ''); return; }
    if (a === 'home-db-new') { homeNewDb(($('fc-home-db-name') && $('fc-home-db-name').value) || ''); return; }
    if (a === 'explorer') { goExplorer(); return; }
    if (a === 'workspace') { state.home = false; render(); return; }
    if (a === 'names') { openCleanNamesDialog(); return; }
    if (a === 'album-discogs-save') {
      const inp = $('fc-discogs-token');
      albumDiscogsTokenSet(inp ? inp.value : '');
      discogsTokenMsg = albumDiscogsToken() ? 'Token saved.' : 'Token removed.';
      refreshAlbumSourceUI();
      toast(albumDiscogsToken() ? 'Discogs token saved in this browser.' : 'Discogs token removed.');
      return;
    }
    if (a === 'album-discogs-forget') {
      albumDiscogsTokenSet('');
      discogsTokenMsg = 'Token removed from this browser.';
      refreshAlbumSourceUI();
      toast('Discogs token removed from this browser.');
      return;
    }
    if (a === 'album-discogs-test') {
      const A = window.FileCraftAlbums;
      const inp = $('fc-discogs-token');
      const tok = (inp && inp.value.trim()) || albumDiscogsToken();
      if (!A || typeof A.discogsTestToken !== 'function') { toast('The album lookup is not available.'); return; }
      if (!tok) { discogsTokenMsg = 'Paste your Discogs token first.'; refreshAlbumSourceUI(); toast(discogsTokenMsg); return; }
      discogsTokenMsg = 'Testing the token…';
      refreshAlbumSourceUI();
      (async () => {
        const r = await A.discogsTestToken(tok);
        discogsTokenMsg = r && r.ok ? (r.message || 'Token works. Discogs answered.') : ((r && r.error) || 'Discogs did not answer.');
        refreshAlbumSourceUI();
        toast(discogsTokenMsg);
      })();
      return;
    }
    if (a === 'folder-cover-more') {
      const eid = Number(btn.dataset.id) || (entry && entry.id) || 0;
      const target = state.entries.find((x) => x.id === eid) || entry;
      const node = target ? findFolderNode(target.node, btn.dataset.path || '') : null;
      if (node && folderCoverScanMore(target, node)) { renderMain(); toast('Checked the next 20 audio files for more covers.'); }
      return;
    }
    if (a === 'folder-cover-pick') {
      const eid = Number(btn.dataset.id) || (entry && entry.id) || 0;
      const target = state.entries.find((x) => x.id === eid) || entry;
      const node = target ? findFolderNode(target.node, btn.dataset.path || '') : null;
      if (node && pickFolderCover(target, node, btn.dataset.key || '')) { renderMain(); toast('Folder cover set in this browser. The files are not changed.'); }
      return;
    }
    if (a === 'album-lookup') {
      const eid = Number(btn.dataset.id) || (entry && entry.id) || 0;
      const target = state.entries.find((x) => x.id === eid) || entry;
      const input = $('fc-album-q');
      if (target) runAlbumLookup(target, input ? input.value : '');
      return;
    }
    if (a === 'album-folder') {
      const eid = Number(btn.dataset.id) || 0;
      const target = state.entries.find((x) => x.id === eid) || (entry && entry.type === 'folder' ? entry : null);
      if (target) openAlbumFolderDialog(target);
      return;
    }
    if (a === 'tag-edit') {
      const eid = Number(btn.dataset.id) || 0;
      const target = state.entries.find((x) => x.id === eid) || (entry && entry.type === 'folder' ? entry : null);
      if (target) openTagEditorDialog(target);
      return;
    }
    if (a === 'te-save') { openTagSaveConfirm(); return; }
    if (a === 'te-mask-read') { tagEditorMaskRead(); return; }
    if (a === 'te-mask-names') { tagEditorMaskNames(); return; }
    if (a === 'te-layout-save') {
      const te = state.tagEditor;
      if (!te) return;
      const t = tagEditorTools(te);
      const mask = String(t.nameMask || '').trim();
      const nameInp = $('fc-te-layout-name');
      const name = String((nameInp && nameInp.value) || t.layoutName || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      te.toolsOpen = true;
      if (!name) { te.message = 'Type a layout name first.'; syncTagEditorDialog(); return; }
      if (!mask) { te.message = 'Type a mask for the new names first.'; syncTagEditorDialog(); return; }
      const saved = tagLayoutsAll();
      const i = saved.findIndex((x) => x.name.toLowerCase() === name.toLowerCase());
      if (i >= 0) saved[i] = { name: name, mask: mask }; else saved.push({ name: name, mask: mask });
      const clean = tagLayoutsWrite(saved);
      t.layoutName = name;
      te.message = 'Layout "' + name + '" saved in this browser (' + clean.length + ' saved layout' + (clean.length === 1 ? '' : 's') + ').';
      syncTagEditorDialog();
      toast(te.message);
      return;
    }
    if (a === 'te-layout-del') {
      const te = state.tagEditor;
      if (!te) return;
      const t = tagEditorTools(te);
      const saved = tagLayoutsAll();
      const nameInp = $('fc-te-layout-name');
      const name = String((nameInp && nameInp.value) || t.layoutName || '').replace(/\s+/g, ' ').trim();
      let idx = name ? saved.findIndex((x) => x.name.toLowerCase() === name.toLowerCase()) : -1;
      if (idx < 0) idx = saved.findIndex((x) => x.mask === String(t.nameMask || '').trim());
      te.toolsOpen = true;
      if (idx < 0) { te.message = 'Pick a saved layout in Folder templates or type its name, then select Delete layout.'; syncTagEditorDialog(); return; }
      const gone = saved[idx].name;
      saved.splice(idx, 1);
      const clean = tagLayoutsWrite(saved);
      if (t.layoutName && t.layoutName.toLowerCase() === gone.toLowerCase()) t.layoutName = '';
      te.message = 'Layout "' + gone + '" deleted. ' + clean.length + ' saved layout' + (clean.length === 1 ? '' : 's') + ' left.';
      syncTagEditorDialog();
      toast(te.message);
      return;
    }
    if (a === 'te-all-set') { teAlbumSetAll(); return; }
    if (a === 'te-all-number') { teAlbumNumberTracks(); return; }
    if (a === 'te-all-fill') { teAlbumFillFromFirst(); return; }
    if (a === 'te-fn-add') { tagEditorFnAdd(); return; }
    if (a === 'te-fn-apply') { tagEditorFnApply(); return; }
    if (a === 'te-step-del') { tagEditorStepDel(Number(btn.dataset.index)); return; }
    if (a === 'te-action-load') { tagEditorActionLoad(); return; }
    if (a === 'te-action-del') { tagEditorActionDel(); return; }
    if (a === 'te-action-save') { tagEditorActionSave(); return; }
    if (a === 'te-acoustid-save') { tagEditorKeySave(); return; }
    if (a === 'te-acoustid') { runTagAcoustid(Number(btn.dataset.index)); return; }
    if (a === 'te-bpm') { runTagBpm(Number(btn.dataset.index)); return; }
    if (a === 'te-bpm-all') { runTagBpmAll(); return; }
    if (a === 'te-acoustid-use') { tagEditorUseAcoustid(Number(btn.dataset.index), Number(btn.dataset.cand)); return; }
    if (a === 'te-undo') { openTagUndoConfirm(); return; }
    if (a === 'te-cover') { tagCoverOpen(Number(btn.dataset.index)); return; }
    if (a === 'te-cover-pick') { const fi = $('fc-te-cover-file'); if (fi) fi.click(); return; }
    if (a === 'te-cover-web') { tagCoverWeb(); return; }
    if (a === 'te-cover-amazon') { const te = state.tagEditor; if (te && te.cover) { te.cover.amazonOpen = !te.cover.amazonOpen; syncTagEditorDialog(); } return; }
    if (a === 'te-cover-amazon-get') { tagCoverAmazon(); return; }
    if (a === 'te-cover-remove') { tagCoverRemove(); return; }
    if (a === 'te-cover-revert') { tagCoverRevert(); return; }
    if (a === 'te-cover-close') { tagCoverClose(); return; }
    if (a === 'te-dups') { openTagDups(); return; }
    if (a === 'te-check') { openTagCheck(); return; }
    if (a === 'te-release') { openTagRelease(); return; }
    if (a === 'te-release-search') { runTagReleaseSearch(); return; }
    if (a === 'te-release-amazon') { tagReleaseAmazon(); return; }
    if (a === 'te-release-pick') { runTagReleasePick(btn.dataset.id || ''); return; }
    if (a === 'te-release-apply') { runTagReleaseApply(); return; }
    if (a === 'te-release-close') { tagReleaseClose(); return; }
    if (a === 'te-scan') { openTagScan(); return; }
    if (a === 'te-scan-start') { runTagScan(); return; }
    if (a === 'te-scan-stop') { if (state.tagEditor && state.tagEditor.scan) state.tagEditor.scan.stop = true; return; }
    if (a === 'te-scan-close') { tagScanClose(); return; }
    if (a === 'album-amazon') { openAlbumAmazonDialog(Number(btn.dataset.index)); return; }
    if (a === 'album-amazon-go') { runAlbumAmazon(); return; }
    if (a === 'album-amazon-back') { albumAmazonBack(); return; }
    if (a === 'album-pick') {
      const key = btn.dataset.key || '';
      const idx = Number(btn.dataset.index);
      if (idx >= 0 && state.albumFolder) {
        const ctx = state.albumFolder, it = ctx.items[idx], c = it && albumPickFind(it.res, key);
        if (c) { albumPickToGuess(it, c); syncAlbumFolderDialog(); toast('Using ' + albumPickLabel(c) + '.'); }
      } else {
        const e2 = activeEntry(), st = e2 && state.albums[e2.id];
        const c = st && albumPickFind(st.res, key);
        if (e2 && c) { st.pick = key; st.pickCand = c; refreshAlbumCard(e2); toast('Using ' + albumPickLabel(c) + '.'); }
      }
      return;
    }
    if (a === 'album-pick-use') { albumPickUse(btn.dataset.ci); return; }
    if (a === 'album-cover-pick') { openAlbumCoverPicker(Number(btn.dataset.index), btn.dataset.mbid || '', btn.dataset.source || '', btn.dataset.release || ''); return; }
    if (a === 'album-discogs-details') { openDiscogsDetails(btn.dataset.release || '', btn.dataset.from === 'pick'); return; }
    if (a === 'album-mb-details') { openMbDetails(btn.dataset.mbid || '', btn.dataset.from === 'pick'); return; }
    if (a === 'album-cover-next') { albumCoverNext(); return; }
    if (a === 'album-cover-write') { runAlbumCoverWrite(); return; }
    if (a === 'album-cover-back') { albumCoverBack(); return; }
    if (a === 'album-english') {
      const eid = Number(btn.dataset.id) || (entry && entry.id) || 0;
      const target = state.entries.find((x) => x.id === eid) || entry;
      if (target) runAlbumEnglish(target);
      return;
    }
    if (a === 'album-folder-en') { if (state.albumFolder) runAlbumFolderEnglish(Number(btn.dataset.index)); return; }
    if (a === 'album-folder-open') { if (state.albumFolder) runAlbumFolderOpen(Number(btn.dataset.index)); return; }
    if (a === 'album-folder-up') { runAlbumFolderUp(); return; }
    if (a === 'album-folder-lookup') { if (state.albumFolder) runAlbumFolderLookup(Number(btn.dataset.index)); return; }
    if (a === 'album-folder-all') { if (state.albumFolder) runAlbumFolderLookupAll(); return; }
    if (a === 'album-folder-copyall') { albumFolderCopyAll(); return; }
    if (a === 'album-folder-renames') { runAlbumFolderRenames(); return; }
    if (a === 'album-folder-move') { openAlbumMove(); return; }
    if (a === 'album-move-preview') { albumMovePreview(); return; }
    if (a === 'album-move-all') { albumMoveSetAll(true); return; }
    if (a === 'album-move-none') { albumMoveSetAll(false); return; }
    if (a === 'layout-names-open') { openLayoutNamesDialog(btn.dataset.name || ''); return; }
    if (a === 'layout-name-add') { layoutNameAddFrom(btn); return; }
    if (a === 'layout-name-remove') { layoutNameRemoveFrom(btn); return; }
    if (a === 'album-rename-all') { albumRenameSetAll(true); return; }
    if (a === 'album-rename-none') { albumRenameSetAll(false); return; }
    if (a === 'types') { openTypes(); return; }
    if (a === 'types-state') { state.types.state = btn.dataset.state; renderTypes(); return; }
    if (a === 'types-close') { closeTypes(); return; }
    if (a === 'types-make-one') {
      if (!Types) return;
      const t = Types.types.find((x) => x.ext === btn.dataset.ext && x.how === btn.dataset.how);
      if (t) makeTypeTestFiles([t]);
      return;
    }
    if (a === 'types-make-all') {
      if (Types) makeTypeTestFiles(Types.types);
      return;
    }
    if (a === 'library') { openLibraryScreen(); return; }
    if (a === 'history') { openHistoryDialog(); return; }
    if (a === 'history-search') { runHistorySearch(false); return; }
    if (a === 'history-rescan') { runHistorySearch(true); return; }
    if (a === 'history-folder-files') { toggleHistoryFolderFiles(btn.dataset.id || ''); return; }
    if (a === 'history-folder-open') { openHistoryFolder(btn.dataset.id || ''); return; }
    if (a === 'history-folder-allow') { allowHistoryFolder(btn.dataset.id || ''); return; }
    if (a === 'history-folder-remove') { removeHistoryFolder(btn.dataset.id || ''); return; }
    if (a === 'history-hit-open') { openHistoryFile(btn.dataset.id || '', btn.dataset.rel || '', btn.dataset.name || ''); return; }
    if (a === 'history-view-open') { openHistoryView(btn.dataset.id || ''); return; }
    if (a === 'history-view-remove') { removeHistoryView(btn.dataset.id || ''); return; }
    if (a === 'history-views-clear') { clearHistoryViews(); return; }
    if (a === 'history-show-all') { histState().showAll = true; syncHistoryDialog(); return; }
    if (a === 'open') { leaveLibrary(); $('fc-file').click(); return; }
    if (a === 'folder') { leaveLibrary(); $('fc-folder').click(); return; }
    if (a === 'db-add-case') { addCaseFolderToDb(Number(btn.dataset.id), btn.dataset.path || ''); return; }
    if (a === 'sample') { leaveLibrary(); addSamples(); return; }
    if (a === 'clear') { clearAll(); return; }
    if (a === 'tree-check') { const key = btn.dataset.key || ''; state.pendingSelFocus = key; treeToggleCheck(key); renderSidebar(); return; }
    if (a === 'tree-sel-all') { treeSelectAll(!!btn.checked); return; }
    if (a === 'archive-add') { addSelectionToArchive(); return; }
    if (a === 'base-path') { openBasePathDialog(); return; }
    if (a === 'en-name-try') {
      const eid = Number(btn.dataset.id) || 0;
      const target = state.entries.find((x) => x.id === eid) || activeEntry();
      const prev = target && state.enName ? state.enName[target.id] : null;
      /* Try again after a result asks the engine again instead of showing the cached answer. */
      tryEnglishName(target, !!(prev && prev.text));
      return;
    }
    if (a === 'en-name-rename') {
      const eid = Number(btn.dataset.id) || 0;
      const target = state.entries.find((x) => x.id === eid) || entry;
      const st = target && state.enName ? state.enName[target.id] : null;
      if (target && st && st.text && target.name !== st.text) {
        const to = st.text;
        renameCaseEntry(target, to);
        render();
        toast('Renamed to "' + to + '" in Case files. Size, type, hash and other facts stay the same.');
      }
      return;
    }
    if (a === 'select') {
      state.home = false;
      treeClickSelect(btn, ev);
      state.active = Number(btn.dataset.id);
      const sel = activeEntry();
      if (sel && sel.type !== 'folder') state.tab = defaultTabFor(sel);
      render();
      return;
    }
    if (a === 'tree-toggle') {
      const folderEntry = state.entries.find((e) => e.id === Number(btn.dataset.id) && e.type === 'folder');
      if (!folderEntry) return;
      const node = findFolderNode(folderEntry.node, btn.dataset.path || '');
      if (!node) return;
      const key = keyFolder(folderEntry.id, node.relPath);
      if (state.expanded.has(key)) state.expanded.delete(key);
      else {
        state.expanded.add(key);
        if (!node.loaded) loadFolderNode(node).then(() => { renderSidebar(); const cur = activeEntry(); if (cur && cur.type === 'folder' && cur.id === folderEntry.id && (cur.openPath || '') === node.relPath) renderMain(); });
      }
      renderSidebar();
      return;
    }
    if (a === 'folder-open' || a === 'folder-crumb') {
      if (a === 'folder-open') treeClickSelect(btn, ev);
      const folderEntry = state.entries.find((e) => e.id === Number(btn.dataset.id) && e.type === 'folder');
      if (!folderEntry) return;
      state.home = false;
      folderEntry.openPath = btn.dataset.path || '';
      state.active = folderEntry.id;
      expandTreePath(folderEntry, folderEntry.openPath);
      render();
      return;
    }
    if (a === 'folder-level') {
      const folderEntry = state.entries.find((e) => e.id === Number(btn.dataset.id) && e.type === 'folder');
      if (!folderEntry) return;
      const node = findFolderNode(folderEntry.node, btn.dataset.path || '') || folderEntry.node;
      openFolderLevelDialog(folderEntry, node);
      return;
    }
    if (a === 'folder-level-album') {
      const folderEntry = state.entries.find((e) => e.id === Number(btn.dataset.id) && e.type === 'folder');
      if (!folderEntry) return;
      const node = findFolderNode(folderEntry.node, btn.dataset.path || '') || folderEntry.node;
      state.folderLevel = null;
      openAlbumFolderDialog(folderEntry, node);
      return;
    }
    if (a === 'folder-file') {
      treeClickSelect(btn, ev);
      const folderEntry = state.entries.find((e) => e.id === Number(btn.dataset.id) && e.type === 'folder');
      if (!folderEntry) return;
      const node = findFolderNode(folderEntry.node, btn.dataset.path || '');
      const fileRec = node && node.files ? node.files[Number(btn.dataset.index)] : null;
      if (fileRec) { expandTreePath(folderEntry, node.relPath); openFolderFile(folderEntry, node, fileRec); }
      return;
    }
    if (a === 'remove') { removeEntry(Number(btn.dataset.id)); return; }
    if (a === 'tab') { state.tab = btn.dataset.tab; renderMain(); return; }
    if (a === 'copy') {
      const text = btn.dataset.copy || '';
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('Copied')).catch(() => toast('Copy failed'));
      else toast('Copy is not available here');
      return;
    }
    if (a === 'pmode') { if (entry) { state.pmode[entry.id] = btn.dataset.mode; renderMain(); } return; }
    if (a === 'img-zoom') {
      if (!entry) return;
      state.pzoom[entry.id] = state.pzoom[entry.id] === '100' ? 'fit' : '100';
      renderMain();
      return;
    }
    if (a === 'pdf-prev' || a === 'pdf-next') {
      if (!entry) return;
      const rec = state.pdf.get(entry.id);
      if (!rec) return;
      rec.page += a === 'pdf-next' ? 1 : -1;
      renderMain();
      return;
    }
    if (a === 'zip-peek') { if (entry && entry.zip) zipPeek(entry, Number(btn.dataset.i)); return; }
    if (a === 'zip-save') { if (entry && entry.zip) zipSave(entry, Number(btn.dataset.i)); return; }
    if (a === 'zip-close') { const v = $('fc-entry-view'); if (v) { v.hidden = true; v.innerHTML = ''; } return; }
    if (a === 'convert') { if (entry) doConvert(entry, btn.dataset.conv); return; }
    if (a === 'again') {
      if (!entry) return;
      const lc = state.lastConv[entry.id];
      if (lc && !lc.error) {
        download(lc.name, lc.text !== undefined ? lc.text : lc.bytes, lc.mime);
        toast('Saved ' + lc.name);
      }
      return;
    }
    if (a && a.startsWith('hex-')) {
      if (!entry) return;
      const len = (entry.bytes || entry.head || EMPTY_BYTES).length;
      const pages = Math.max(1, Math.ceil(len / HEX_PER));
      let off = entry.hexOff || 0;
      if (a === 'hex-first') off = 0;
      else if (a === 'hex-prev') off = Math.max(0, off - HEX_PER);
      else if (a === 'hex-next') off = Math.min((pages - 1) * HEX_PER, off + HEX_PER);
      else if (a === 'hex-last') off = (pages - 1) * HEX_PER;
      else if (a === 'hex-go') {
        const inp = $('fc-hex-input');
        let n = Number(inp && inp.value);
        if (!isFinite(n)) n = 0;
        n = Math.max(0, Math.min(Math.max(0, len - 1), Math.floor(n)));
        off = Math.floor(n / HEX_PER) * HEX_PER;
      }
      entry.hexOff = off;
      renderMain();
      return;
    }
  }

  function init() {
    const badge = $('fc-build');
    if (badge) badge.textContent = 'Build ' + BUILD;
    document.querySelectorAll('[data-action="open"]').forEach((b) => { if (!b.title) b.title = 'Add files to the Explorer. They are kept in Temp (this browser), also when a database is in use. Right-click a row to put a copy in a database.'; });
    document.querySelectorAll('[data-action="folder"]').forEach((b) => { if (!b.title) b.title = 'Add a folder to the Explorer. It is kept in Temp (this browser), also when a database is in use. Right-click a row to put a copy in a database.'; });
    $('fc-file').addEventListener('change', (e) => {
      const files = e.target.files;
      if (files && files.length) addFiles(files);
      e.target.value = '';
    });
    $('fc-folder').addEventListener('change', (e) => {
      const files = e.target.files;
      if (files && files.length) {
        const root = folderEntryFromFiles(files);
        if (root) addDroppedRoots([root]);
      }
      e.target.value = '';
    });
    document.addEventListener('click', (e) => {
      const inCtx = e.target.closest && e.target.closest('#fc-ctx');
      if (!inCtx) hideTreeCtx();
      const dlgBtn = e.target.closest && e.target.closest('[data-dialog-act]');
      if (dlgBtn && state.dialog) {
        const b = (state.dialog.buttons || [])[Number(dlgBtn.dataset.dialogAct)];
        if (b && typeof b.act === 'function') b.act();
        return;
      }
      if (e.target.closest && e.target.closest('[data-action="dialog-cancel"]')) { closeDialog(); return; }
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      if (btn.disabled) return;
      onAction(btn, e);
    });
    const dlgEl = $('fc-dialog');
    if (dlgEl) dlgEl.addEventListener('mousedown', (e) => { if (e.target === dlgEl) dialogBackdropClose(); });
    /* A cover picture that does not load (no cover in the archive) is hidden. */
    document.addEventListener('error', (e) => {
      const t = e.target;
      if (t && t.classList && t.classList.contains('fc-cover')) t.style.display = 'none';
    }, true);
    const ctxEl = $('fc-ctx');
    if (ctxEl) {
      ctxEl.addEventListener('contextmenu', (e) => e.preventDefault());
      ctxEl.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { hideTreeCtx(); return; }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const btns = Array.from(ctxEl.querySelectorAll('button'));
        if (!btns.length) return;
        e.preventDefault();
        const i = btns.indexOf(document.activeElement);
        const j = e.key === 'ArrowDown' ? (i + 1) % btns.length : (i - 1 + btns.length) % btns.length;
        btns[j].focus();
      });
    }
    window.addEventListener('resize', hideTreeCtx);
    window.addEventListener('scroll', hideTreeCtx, true);
    const listEl = $('fc-list');
    if (listEl) {
      listEl.addEventListener('contextmenu', (e) => {
        const row = e.target.closest && e.target.closest('.fc-item');
        if (!row) return;
        e.preventDefault();
        selectForCtx(row.dataset.key || '', e.ctrlKey || e.metaKey);
        renderSidebar();
        showTreeCtx(e.clientX, e.clientY);
      });
      listEl.addEventListener('keydown', (e) => {
        const btn = e.target.closest && e.target.closest('.fc-item-main');
        if (!btn) return;
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault();
          const k = rowKeyOf(btn);
          selectForCtx(k, false);
          renderSidebar();
          const b2 = Array.from(listEl.querySelectorAll('.fc-item-main')).find((x) => x.dataset.key === k) || btn;
          focusTreeKey(k);
          const r = b2.getBoundingClientRect();
          showTreeCtx(Math.round(r.left + 24), Math.round(r.bottom + 2));
          return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
          const btns = Array.from(listEl.querySelectorAll('.fc-item-main'));
          const i = btns.indexOf(btn);
          if (i < 0) return;
          e.preventDefault();
          let j = i;
          if (e.key === 'ArrowDown') j = Math.min(btns.length - 1, i + 1);
          else if (e.key === 'ArrowUp') j = Math.max(0, i - 1);
          else if (e.key === 'Home') j = 0;
          else j = btns.length - 1;
          const k = btns[j] && btns[j].dataset.key ? btns[j].dataset.key : '';
          if (!k) return;
          state.sel.clear(); state.sel.add(k); state.selAnchor = k;
          renderSidebar();
          focusTreeKey(k);
          return;
        }
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          const li = btn.closest('.fc-item');
          const twisty = li && li.querySelector('.fc-twisty[data-action="tree-toggle"]');
          if (!twisty) return;
          const open = (twisty.getAttribute('aria-label') || '').indexOf('Collapse') === 0;
          if ((e.key === 'ArrowRight' && !open) || (e.key === 'ArrowLeft' && open)) {
            e.preventDefault();
            const k = rowKeyOf(btn);
            twisty.click();
            focusTreeKey(k);
          }
          return;
        }
      });
    }
    const sideEl = document.querySelector('.fc-side');
    if (sideEl) {
      sideEl.addEventListener('contextmenu', (e) => {
        if (e.target.closest && e.target.closest('.fc-item')) return;
        e.preventDefault();
        showTreeCtx(e.clientX, e.clientY);
      });
    }
    const panelEl = $('fc-panel');
    if (panelEl) {
      panelEl.addEventListener('contextmenu', (e) => {
        const row = e.target.closest && e.target.closest('.fc-fold-row[data-key]');
        if (!row) return;
        e.preventDefault();
        selectForCtx(row.dataset.key, e.ctrlKey || e.metaKey);
        renderSidebar();
        showTreeCtx(e.clientX, e.clientY);
      });
    }
    document.addEventListener('change', (e) => {
      const t = e.target;
      if (t && t.dataset && t.dataset.change === 'enc') {
        const entry = activeEntry();
        if (entry) { state.enc[entry.id] = t.value; renderMain(); }
      }
      if (t && t.dataset && t.dataset.albumEn === 'entry') applyAlbumEntryEnglish(t);
      else if (t && t.dataset && t.dataset.albumEn === 'folder') applyAlbumFolderEnglish(t);
      else if (t && t.tagName === 'SELECT' && t.dataset && t.dataset.albumLevel !== undefined) applyAlbumFolderLevel(t);
      else if (t && t.tagName === 'SELECT' && t.dataset && t.dataset.levelFor) applyFolderLevelSelect(t);
      else if (t && t.tagName === 'SELECT' && t.id === 'fc-album-source') {
        albumSourceSet(t.value);
        syncAlbumFolderDialog();
        const ae = activeEntry();
        if (ae && ae.type !== 'folder') refreshAlbumCard(ae);
      }
      else if (t && t.dataset && t.dataset.renameRow !== undefined && state.albumRename && state.albumRename.step === 'pick') {
        const row = state.albumRename.rows[Number(t.dataset.renameRow)];
        if (row) row.on = !!t.checked;
        albumRenameSyncPick();
      }
      else if (t && t.dataset && t.dataset.moveRow !== undefined && state.albumMove && state.albumMove.step === 'pick') {
        const row = state.albumMove.rows[Number(t.dataset.moveRow)];
        if (row) row.on = !!t.checked;
        albumMoveSyncPick();
      }
      else if (t && t.id === 'fc-move-preset' && state.albumMove) {
        if (t.value) { state.albumMove.mask = t.value; const mi = $('fc-move-mask'); if (mi) mi.value = t.value; }
        else { const cur = state.albumMove.mask; t.value = Array.from(t.options).some((o) => o.value === cur) ? cur : ''; }
      }
      else if (t && t.dataset && t.dataset.teF && state.tagEditor) {
        const it = state.tagEditor.files[Number(t.dataset.teI)];
        if (it) {
          const f = t.dataset.teF, Tw = window.FileCraftTagWrite;
          if (Tw && (f === 'track' || f === 'disc') && String(t.value || '').trim()) {
            const nv = f === 'track' ? Tw.formatTrack(t.value) : Tw.formatDisc(t.value);
            if (nv) { it.edits[f] = nv; t.value = nv; }
          }
          t.classList.toggle('fc-te-dirty', teIsDirty(it, f));
        }
      }
      else if (t && t.id === 'fc-te-fn' && state.tagEditor) tagEditorTools(state.tagEditor).fn = t.value;
      else if (t && t.id === 'fc-te-field' && state.tagEditor) tagEditorTools(state.tagEditor).field = t.value;
      else if (t && t.id === 'fc-te-cs' && state.tagEditor) tagEditorTools(state.tagEditor).cs = !!t.checked;
      else if (t && t.id === 'fc-te-saved' && state.tagEditor) tagEditorTools(state.tagEditor).saved = t.value;
      else if (t && t.id === 'fc-te-preset' && state.tagEditor) {
        const tl = tagEditorTools(state.tagEditor);
        tl.nameMask = t.value;
        const mi = $('fc-te-namemask'); if (mi) mi.value = t.value;
        const sv = tagLayoutsAll().find((x) => x.mask === t.value);
        if (sv) { tl.layoutName = sv.name; const ni = $('fc-te-layout-name'); if (ni) ni.value = sv.name; }
      }
      else if (t && t.id === 'fc-caa-size' && state.albumCover) { state.albumCover.size = Number(t.value) || 500; renderAlbumCoverPicker(); }
      else if (t && t.dataset && t.dataset.caaImage !== undefined && state.albumCover) { state.albumCover.sel = Number(t.dataset.caaImage) || 0; if (state.albumCover.step === 'pick') renderAlbumCoverPicker(); }
      else if (t && t.id === 'fc-te-cover-file' && state.tagEditor) tagCoverFile(t.files && t.files[0]);
      else if (t && t.dataset && t.dataset.dupGroup !== undefined && state.tagEditor && state.tagEditor.dups && state.tagEditor.dups.keep) { state.tagEditor.dups.keep[Number(t.dataset.dupGroup)] = Number(t.dataset.dupIndex); }
    });
    document.addEventListener('toggle', (e) => {
      const t = e.target;
      if (t && t.id === 'fc-te-tools' && state.tagEditor) state.tagEditor.toolsOpen = !!t.open;
    }, true);
    const empty = $('fc-dropzone');
    if (empty) {
      empty.addEventListener('click', (e) => { if (!e.target.closest('button')) $('fc-file').click(); });
      empty.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('fc-file').click(); } });
    }
    // file tree search and type filter
    const treeSel = $('fc-tree-type');
    if (treeSel && treeSel.options.length <= 1) {
      for (const [value, label] of TREE_TYPES) {
        const o = document.createElement('option'); o.value = value; o.textContent = label; treeSel.appendChild(o);
      }
    }
    if (treeSel) treeSel.addEventListener('change', treeFilterChanged);
    buildTreeFlagControls();
    const treeQ = $('fc-tree-q');
    if (treeQ) {
      let treeTimer = 0;
      treeQ.addEventListener('input', () => { clearTimeout(treeTimer); treeTimer = setTimeout(treeFilterChanged, 140); });
    }
    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      if (state.tab !== 'preview') return;
      const cur = activeEntry();
      if (!cur || cur.type === 'folder') return;
      /* The MIDI player is plain controls, not a canvas: a resize must not restart or stop the music. */
      if (viewerKind(cur) === 'midi') return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const now = activeEntry();
        if (now && now.id === cur.id && state.tab === 'preview') renderMain();
      }, 180);
    });
    // extension list
    const typesBadge = $('fc-types-count');
    if (Types && typesBadge) typesBadge.textContent = String(Types.counts().total);
    const gsel = $('fc-types-group');
    if (gsel && Types) {
      for (const g of Types.groups) { const o = document.createElement('option'); o.value = g; o.textContent = g; gsel.appendChild(o); }
    }
    const tsearch = $('fc-types-search');
    if (tsearch) tsearch.addEventListener('input', () => { state.types.q = tsearch.value; renderTypes(); });
    if (gsel) gsel.addEventListener('change', () => { state.types.group = gsel.value; renderTypes(); });
    const tmodal = $('fc-types');
    if (tmodal) tmodal.addEventListener('mousedown', (e) => { if (e.target === tmodal) closeTypes(); });
    document.addEventListener('input', (e) => {
      const t = e.target;
      if (!t) return;
      if (t.id === 'fc-layout-name-input' && state.layoutNames) { state.layoutNames.input = t.value; return; }
      if (t.id === 'fc-move-mask' && state.albumMove) { state.albumMove.mask = t.value; return; }
      if (t.id === 'fc-hist-q') histState().q = t.value;
      if (t.id === 'fc-te-release-q' && state.tagEditor && state.tagEditor.release) { state.tagEditor.release.q = t.value; return; }
      if (t.id === 'fc-te-amazon-q' && state.tagEditor && state.tagEditor.release) { state.tagEditor.release.amazonQ = t.value; return; }
      if (t.id === 'fc-amazon-item-q' && state.albumAmazon) { state.albumAmazon.input = t.value; return; }
      if (t.id === 'fc-te-amazon-cover' && state.tagEditor && state.tagEditor.cover) { state.tagEditor.cover.amazonQ = t.value; return; }
      const te = state.tagEditor;
      if (!te) return;
      if (t.dataset && t.dataset.teF && t.dataset.teI !== undefined) {
        const it = te.files[Number(t.dataset.teI)];
        if (!it) return;
        it.edits[t.dataset.teF] = t.value;
        t.classList.toggle('fc-te-dirty', teIsDirty(it, t.dataset.teF));
        const nDirty = teDirtyRows(te).length;
        const cnt = $('fc-te-count');
        if (cnt) cnt.textContent = te.files.length + ' audio file' + (te.files.length === 1 ? '' : 's') + ' · ' + nDirty + ' with unsaved edits' + (te.running ? ' · working…' : '');
        const sb = document.querySelector('#fc-dialog-body [data-action="te-save"]');
        if (sb) sb.disabled = !nDirty || te.running;
        return;
      }
      const tl = tagEditorTools(te);
      if (t.id === 'fc-te-readmask') tl.readMask = t.value;
      else if (t.id === 'fc-te-namemask') tl.nameMask = t.value;
      else if (t.id === 'fc-te-arg1') tl.arg1 = t.value;
      else if (t.id === 'fc-te-arg2') tl.arg2 = t.value;
      else if (t.id === 'fc-te-action-name') tl.actionName = t.value;
      else if (t.id === 'fc-te-layout-name') tl.layoutName = t.value;
      else if (t.id === 'fc-te-all-val') tl.allVal = t.value;
      else if (t.id === 'fc-te-all-field') tl.allField = t.value;
      else if (t.id === 'fc-acoustid-key') tl.key = t.value;
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target && e.target.id === 'fc-hist-q') { e.preventDefault(); histState().q = e.target.value; runHistorySearch(false); return; }
      if (e.key === 'Enter' && e.target && e.target.id === 'fc-layout-name-input') { e.preventDefault(); layoutNameAddFrom(null); return; }
      if (e.key === 'Escape') {
        if (state.dialog) { dialogBackdropClose(); return; }
        hideTreeCtx();
        const m = $('fc-types'); if (m && !m.hidden) closeTypes();
      }
    });
    // drag and drop anywhere in the window
    let dragDepth = 0;
    const overlay = $('fc-drop');
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    window.addEventListener('dragenter', (e) => { if (document.body.classList.contains('lib-mode')) return; if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; overlay.hidden = false; });
    window.addEventListener('dragover', (e) => { if (document.body.classList.contains('lib-mode')) return; if (hasFiles(e)) e.preventDefault(); });
    window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) overlay.hidden = true; });
    window.addEventListener('drop', (e) => {
      if (document.body.classList.contains('lib-mode')) return;
      if (!hasFiles(e)) return;
      e.preventDefault(); dragDepth = 0; overlay.hidden = true;
      const roots = [];
      const plain = Array.from(e.dataTransfer.files || []);
      const cand = [];
      const items = e.dataTransfer.items ? Array.from(e.dataTransfer.items) : [];
      for (const it of items) {
        if (it.kind && it.kind !== 'file') continue;
        let hp = null, en = null;
        try { if (typeof it.getAsFileSystemHandle === 'function') hp = it.getAsFileSystemHandle(); } catch (err) { hp = null; }
        try { en = it.webkitGetAsEntry ? it.webkitGetAsEntry() : null; } catch (err) { en = null; }
        if (hp || en) cand.push({ hp, en });
      }
      (async () => {
        for (const c of cand) {
          let h = null;
          if (c.hp) { try { h = await c.hp; } catch (err) { h = null; } }
          if (h && (h.kind === 'directory' || h.kind === 'file')) {
            const files = [];
            if (h.kind === 'directory') await walkDropDirHandle(h, '', files);
            else { try { files.push({ file: await h.getFile(), rel: h.name }); } catch (err) { /* skip an unreadable file */ } }
            const root = dropRootEntry(h, files);
            if (root) roots.push(root);
          } else if (c.en) roots.push(c.en);
        }
        if (roots.length) addDroppedRoots(roots);
        else if (plain.length) addFiles(plain);
      })();
    });
    const homeDbName = $('fc-home-db-name');
    if (homeDbName) homeDbName.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); homeNewDb(homeDbName.value); } });
    window.addEventListener('fc-scanbar', (e) => {
      const t = e && e.detail && e.detail.text;
      if (t) scanBegin('ext', String(t)); else scanEnd('ext');
    });
    window.addEventListener('fc-library-close', () => { render(); refreshDbBar(); });
    window.addEventListener('fc-library-changed', () => { if (!document.body.classList.contains('lib-mode')) refreshDbBar(); });
    window.addEventListener('fc-open-empty-temp', () => { openEmptyTempDialog(); });
    window.addEventListener('fc-go-home', () => { goHome(); refreshDbBar(); });
    window.addEventListener('fc-db-emptied', (e) => {
      const d = (e && e.detail) || {};
      if (d.name) revertSavedFromDb(d.name, d.slug || '');
      renderSidebar();
      const curEntry = activeEntry();
      if (curEntry && curEntry.type === 'folder') renderMain();
      refreshDbBar();
    });
    window.addEventListener('fc-open-file', async (e) => {
      const d = (e && e.detail) || {};
      leaveLibrary();
      try {
        let f;
        if (d.remote) {
          const r = d.remote;
          f = { name: d.name || 'file', size: Number(r.size) || 0, lastModified: d.lastModified || Date.now(), remoteUrl: r.url, remoteHeadUrl: r.headUrl, preSha256: r.sha256 || '' };
        } else if (d.file) {
          f = d.file;
        } else {
          f = new File([d.bytes], d.name || 'file', { type: d.type || '', lastModified: d.lastModified || Date.now() });
        }
        if (d.fullPath) f.fullPath = d.fullPath;
        if (d.fromLibrary && showListed(f)) return;
        await addFiles([f]);
        toast('Opened ' + (f.name || 'file') + ' in FileCraft');
      } catch (err) { toast('Could not open the file: ' + (err.message || err)); }
    });
    window.addEventListener('fc-undone', (e) => {
      const k = e.detail && e.detail.kind;
      if (!undoInline && k !== 'clean' && k !== 'dbfile') reloadFolderEntries();
    });
    window.addEventListener('fc-lib-index', () => {
      renderSidebar();
      const line = document.querySelector('#fc-verdict .fc-onshelf');
      if (line) line.innerHTML = onShelfHTML(activeEntry());
    });
    initSideResize();
    render();
    refreshDbBar();
    restoreCaseStore().finally(() => { casesRestored(); restoreLibraryRoots(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
