/* Library mode screen: shelves, series, search, sources, actions. */
(function () {
  'use strict';

  const Core = window.FileCraftLibCore;
  const Store = window.FileCraftLibStore;
  const Sources = window.FileCraftLibSources;
  const Counts = window.FileCraftCounts || null;
  const Catalogue = window.FileCraftCatalogue || null;

  const READABLE = ['epub', 'pdf', 'cbz', 'cbt', 'cbr', 'cb7', 'fb2', 'fbz', 'zip', 'mobi', 'azw', 'azw3', 'prc', 'djvu', 'djv', 'txt', 'md', 'html', 'htm', 'xhtml'];
  const PAGE = 240;

  const view = { shelf: 'all', query: '', sort: 'title', reverse: false, from: 0, group: null, limit: PAGE, scope: 'selected', stacks: (() => { try { return localStorage.getItem('fc-lib-stacks') === '1'; } catch (e) { return false; } })() };
  /* The chosen sort and the ignored leading words are remembered. */
  const SORT_STORE = 'fc-lib-sort', WORDS_STORE = 'fc-sort-articles';
  const readPref = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } };
  const writePref = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private window */ } };
  {
    const saved = readPref(SORT_STORE), words = readPref(WORDS_STORE);
    if (saved && typeof saved.sort === 'string') { view.sort = saved.sort; view.reverse = !!saved.reverse; }
    if (words) Core.setArticles(words);
  }
  let items = [], sources = [], progress = {}, box = null, body = null, statusEl = null, tabs = null, observer = null;
  const coverUrls = new Map();
  const artFlags = new Map();

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k.startsWith('on')) n.addEventListener(k.slice(2), attrs[k]);
      else if (k === 'text') n.textContent = attrs[k];
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    for (const c of kids) if (c != null && c !== false) n.append(c);
    return n;
  }
  const btn = (label, fn, cls) => el('button', { type: 'button', class: 'btn sm' + (cls ? ' ' + cls : ''), text: label, onclick: fn });
  const say = (msg) => { statusEl.textContent = msg || ''; };

  /* ---------- where an item is: one answer for both views ---------- */
  const keyOf = (name, size) => name + '\u0001' + size;
  let known = new Map(), held = new Map();

  function index(all) {
    const byId = new Map(sources.map((s) => [s.id, s]));
    const shown = new Map(items.filter((i) => i.hash).map((i) => [i.hash, i]));
    known = new Map();
    held = new Map();
    for (const x of all) {
      const key = keyOf(x.name, x.size), source = byId.get(x.source);
      known.set(key, (x.hash && shown.get(x.hash)) || x);
      if (!held.has(key)) held.set(key, new Set());
      if (source) held.get(key).add(source);
    }
    for (const i of items) {
      const own = held.get(keyOf(i.name, i.size));
      if (!i.hash || !own) continue;
      for (const x of all) if (x.hash === i.hash) for (const s of held.get(keyOf(x.name, x.size))) own.add(s);
    }
    window.dispatchEvent(new CustomEvent('fc-lib-index'));
  }

  /* The same words the file list uses: in "database", or Temp. */
  function storage(item) {
    const from = Array.from(held.get(keyOf(item.name, item.size)) || []);
    const named = from.filter((s) => s.type === 'filedb' && !s.temp).map((s) => s.name.replace(/^File library: /, ''));
    if (named.length) return { cls: 'ok', text: 'in "' + named.join('", "') + '"' };
    if (from.some((s) => s.type === 'filedb' || s.type === 'cases')) return { cls: 'temp', text: 'Temp' };
    return { cls: 'temp', text: 'Not in File library' };
  }
  const places = (item) => Array.from(held.get(keyOf(item.name, item.size)) || [], (s) => s.name).join(', ');

  /* The shelf a file in the file list is on. Case files are followed, so one not read yet gets its shelf by name. */
  function placed(name, size, path) {
    const item = known.get(keyOf(name, size));
    const shelf = item ? item.shelf : !/\.(txt|md|html?|xhtml)$/i.test(name) && Core.shelfFor(name, path || name);
    return shelf ? { shelf, label: shelfLabel(shelf), play: shelf === 'music' || shelf === 'video' || (shelf === 'lessons' && (Core.AUDIO.test(name) || Core.VIDEO.test(name))) } : null;
  }

  /* Open what the file list is showing: read or play it, or find it on its shelf. */
  async function openItem(name, size, mode) {
    await show();
    await following;
    const item = known.get(keyOf(name, size));
    if (!item) return say(name + ' is not in the Library yet. Use Add to Library.');
    if (mode === 'read') return primary(item);
    view.scope = 'all';
    view.shelf = item.shelf;
    view.group = null;
    view.query = item.title;
    box.querySelector('input[type="search"]').value = item.title;
    render();
  }

  let everyItem = new Map();
  /* DRM: a locked EPUB stays on the shelf and is marked, as a problem to fix. Checked once per file, remembered. */
  const DRM_KEY = 'fc-drm-v2';   // v1 held verdicts from before fonts stopped counting as DRM
  try { localStorage.removeItem('fc-drm-v1'); } catch (e) { /* fine */ }
  const drmSeen = (() => { try { return JSON.parse(localStorage.getItem(DRM_KEY) || '{}'); } catch (e) { return {}; } })();
  const drmOf = (item) => drmSeen[Sources.stateKey(item)];
  let drmQueue = Promise.resolve(), drmWatch = null;   // checked only when a card's chips come on screen
  /* The Save List's Readable stage reads and records verdicts through here, so both share one memory. */
  window.FileCraftDrm = {
    of: drmOf,
    record(item, verdict) { drmSeen[Sources.stateKey(item)] = verdict || ''; try { localStorage.setItem(DRM_KEY, JSON.stringify(drmSeen)); } catch (e) { /* full */ } },
  };
  function checkDrm(item, chip) {
    if (item.ext !== 'epub' || drmOf(item) !== undefined || !window.FileCraftReader || !window.FileCraftReader.drmOf) return;
    drmQueue = drmQueue.then(async () => {
      /* Only for a card on screen, and never while folders or files are being added. */
      while (busy) await new Promise((r) => setTimeout(r, 1000));
      if (drmOf(item) !== undefined || !chip || !chip.isConnected) return;

      const blob = await Sources.blobFor(item, false).catch(() => null);
      if (!blob) return;
      drmSeen[Sources.stateKey(item)] = (await window.FileCraftReader.drmOf(blob)) || '';
      try { localStorage.setItem(DRM_KEY, JSON.stringify(drmSeen)); } catch (e) { /* full: checked again next time */ }
      if (chip && chip.isConnected) markChip(chip, item);
    });
  }
  function markChip(chip, item) {
    const lock = drmOf(item), ext = String(item.ext || '').toUpperCase();
    chip.classList.toggle('is-locked', !!lock);
    chip.title = lock ? ext + ' locked with DRM (' + lock + '). It stays on the shelf: a problem to fix, for example with the shop you bought it from. ' + item.path
      : 'Open the ' + ext + ': ' + item.path;
  }
  /* The format to open: the shown one, unless it is locked and another format reads. */
  function readable(entry) {
    for (const f of Core.formatsOf(entry)) { const it = f.id === entry.id ? entry : everyItem.get(f.id); if (it && !drmOf(it)) return it; }
    return entry;
  }

  async function reload() {
    const [all, srcs] = await Promise.all([Store.all('items'), Store.all('sources')]);
    sources = srcs;
    progress = {};
    for (const i of all) {
      const s = await Store.get('state', Sources.stateKey(i));
      if (s) progress[i.id] = s;
    }
    /* Of identical files, show the one being read, then one added here, then one that stays readable after a reload. */
    const passing = new Set(srcs.filter((s) => s.type === 'files' || s.type === 'cases').map((s) => s.id));
    everyItem = new Map(all.map((i) => [i.id, i]));
    /* The EPUB and the PDF of one book share a card; each format gets its own chip. */
    items = Core.joinFormats(Core.dedupe(all, (i) => (progress[i.id] ? 4 : 0) + (passing.has(i.source) ? 0 : 2) + (i.linked ? 0 : 1)));
    if (Catalogue) for (const i of items) Catalogue.apply(i, await Catalogue.read(i));
    index(all);
    render();
  }

  /* Take in what the file pages hold, so nothing has to be added a second time. */
  let following = Promise.resolve();
  function follow() {
    following = following.then(async () => {
      try {
        if (await Sources.syncFileCraft(say)) {
          await reload();   // the books show now; identical copies are found afterwards
          if (!busy) say('');
          dupesLater('');
        } else if (!busy && !dupesBusy) say('');
      } catch (e) { say('Could not read FileCraft’s own files: ' + e.message); }
    });
    return following;
  }

  async function saveState(item, patch) {
    const key = Sources.stateKey(item);
    const next = Object.assign({}, await Store.get('state', key), patch, { at: Date.now() });
    progress[item.id] = next;
    await Store.put('state', key, next);
  }

  /* Run a source task, showing progress and errors in the status line. */
  let busy = false;
  let dupesBusy = null;
  function dupesLater(note) {
    if (dupesBusy) return;
    dupesBusy = (async () => {
      let shownAt = 0;
      try {
        await Sources.markDuplicates((m) => { if (Date.now() - shownAt > 800) { shownAt = Date.now(); say((note ? note + ' · ' : '') + m.replace('…', ' (in the background)…')); } });
        await reload();
        say(note || '');
      } catch (e) { /* duplicates stay unmarked until next time */ }
      finally { dupesBusy = null; }
    })();
  }
  async function task(fn) {
    if (busy) return say('Please wait for the current scan to finish.');
    busy = true;
    try {
      say('Working…');
      await following;
      const source = await fn(say);
      /* Show the shelves straight away; identical copies are found afterwards in the background. */
      await reload();
      const done = source && source.message ? source.message : source && source.name ? 'Added ' + source.name + ': ' + source.count + ' items.' : '';
      say(done);
      dupesLater(done);
    } catch (e) {
      say(e && e.name === 'AbortError' ? '' : (e && e.message) || String(e));
    } finally { busy = false; }
  }

  /* ---------- drag and drop, and files sent over from the inspector ---------- */
  const shelfLabel = (id) => (Core.SHELVES.find((s) => s.id === id) || {}).label || id;

  /* Some browsers never settle the handle request for a dropped folder, so don't wait forever. */
  const soon = (promise) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, 1500, null))]);

  /* Must run inside the drop event: the browser empties dataTransfer afterwards. */
  function takeDrop(dt) {
    const list = Array.from(dt.items || []).filter((i) => i.kind === 'file').map((i) => ({
      file: i.getAsFile(),
      entry: i.webkitGetAsEntry ? i.webkitGetAsEntry() : null,
      handle: i.getAsFileSystemHandle ? soon(i.getAsFileSystemHandle().catch(() => null)) : Promise.resolve(null),
    }));
    return list.length ? list : Array.from(dt.files || []).map((file) => ({ file, entry: null, handle: Promise.resolve(null) }));
  }

  async function entryFiles(entry, prefix, out) {
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      out.push({ file, path: prefix + entry.name });
      return;
    }
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) return;
      for (const child of batch) await entryFiles(child, prefix + entry.name + '/', out);
    }
  }

  async function handleDrop(dropped, shelf) {
    const picks = [], dirs = [], loose = [];
    for (const d of dropped) {
      const handle = await d.handle;
      if (handle && handle.kind === 'directory') dirs.push(handle);
      else if (d.entry && d.entry.isDirectory) {
        try { await entryFiles(d.entry, '', loose); } catch (e) { say('A dropped folder could not be read.'); }
      } else if (d.file) picks.push({ file: d.file, handle: handle || null });
    }
    if (loose.length) {
      /* No folder handle: keep the folder names, which series and shelves are read from. */
      for (const f of loose) Object.defineProperty(f.file, 'webkitRelativePath', { value: f.path, configurable: true });
    }
    addDialog({ picks, dirs, folderFiles: loose.map((f) => f.file) }, shelf);
  }

  /* what: { picks: [{file, handle}], dirs: [handle], folderFiles: [File], similar: [File] } */
  function addNow(what, shelf, extra) {
    const picks = (what.picks || []).concat(extra || []), dirs = what.dirs || [], folderFiles = what.folderFiles || [];
    task(async (p) => {
      const notes = [];
      for (const dir of dirs) { const s = await Sources.addHandle(dir, p, shelf); notes.push(s.name + ': ' + s.count + ' items'); }
      if (folderFiles.length) { const s = await Sources.addFiles(folderFiles, p, shelf); notes.push(s.name + ': ' + s.count + ' items'); }
      if (picks.length) {
        const r = await Sources.addPicked(picks, p, shelf);
        notes.push(r.added + ' added' + (r.duplicates ? ', ' + r.duplicates + ' already in the library' : '') + (r.skipped ? ', ' + r.skipped + ' not a supported type' : '') + (r.session ? ' (' + r.session + ' will need adding again after a reload)' : ''));
      }
      view.scope = 'all';
      if (shelf) { view.shelf = shelf; view.group = null; }
      return { message: 'Library: ' + notes.join('; ') + '.' };
    });
  }

  function addDialog(what, preferred) {
    const picks = what.picks || [], dirs = what.dirs || [], folderFiles = what.folderFiles || [], similar = what.similar || [];
    const names = [...picks.map((p) => p.file.name), ...folderFiles.map((f) => f.name)];
    const shelves = Core.SHELVES.filter((s) => dirs.length || names.some((n) => Core.canShelve(n, s.id)));
    if (!shelves.length) return say('Nothing there can go in the Library (music, video, books, comics, magazines or newspapers).');
    const guesses = new Set(picks.map((p) => Core.shelfFor(p.file.name, p.file.name)).filter(Boolean));
    const guess = !dirs.length && !folderFiles.length && guesses.size === 1 ? shelfLabel([...guesses][0]) : '';
    const select = el('select', { 'aria-label': 'Shelf' },
      el('option', { value: '', text: guess ? 'Automatic (' + guess + ')' : 'Automatic (by type and folder name)' }),
      ...shelves.map((s) => el('option', { value: s.id, text: s.label })));
    if (shelves.some((s) => s.id === preferred)) select.value = preferred;
    const also = similar.length ? el('input', { type: 'checkbox' }) : null;
    const what1 = names.length === 1 && !dirs.length ? names[0]
      : [names.length ? names.length + ' files' : '', ...dirs.map((d) => 'folder “' + d.name + '”')].filter(Boolean).join(', ');
    const add = (extra) => {
      const shelf = select.value || undefined;
      d.close();
      addNow(what, shelf, (extra || []).concat(also && also.checked ? similar.map((file) => ({ file })) : []));
    };
    const one = picks.length === 1 && !dirs.length && !folderFiles.length ? picks[0] : null;
    const d = dialog('Add to Library',
      el('p', { class: 'lib-facts', text: what1 }),
      el('label', {}, el('span', { text: 'Put on shelf' }), select),
      also ? el('label', { class: 'lib-check' }, also, el('span', { text: 'Also add ' + similar.length + ' similar file' + (similar.length === 1 ? '' : 's') + ' from the same folder' })) : null,
      el('p', { class: 'lib-facts', text: 'Identical files are added once. Nothing is uploaded, and your files are not changed.' }),
      el('div', { class: 'lib-actions' },
        btn('Add', () => add(), 'primary'),
        one && window.showDirectoryPicker ? btn('Find similar in its folder…', async () => {
          let found;
          try {
            const dir = await window.showDirectoryPicker(Object.assign({ mode: 'read' }, one.handle ? { startIn: one.handle } : {}));
            say('Looking for similar files…');
            found = await Sources.findSimilar(dir, one.file.name, say);
          } catch (e) { say(e && e.name === 'AbortError' ? '' : e.message); return; }
          say('');
          const others = found.filter((f) => !(f.file.name === one.file.name && f.file.size === one.file.size));
          if (!others.length) say('No other similar files there.');
          else if (window.confirm('Found ' + others.length + ' similar file' + (others.length === 1 ? '' : 's') + '. Add them as well?')) add(others);
        }) : null));
  }

  function moveDialog(list, title) {
    const shelves = Core.SHELVES.filter((s) => list.every((i) => Core.canShelve(i.name, s.id) || i.shelf === s.id));
    const select = el('select', { 'aria-label': 'Shelf' }, ...shelves.map((s) => el('option', { value: s.id, text: s.label })));
    select.value = list[0].shelf;
    const d = dialog('Move to shelf', el('p', { class: 'lib-facts', text: title }), el('label', {}, el('span', { text: 'Shelf' }), select),
      el('div', { class: 'lib-actions' }, btn('Move', () => {
        d.close();
        task(async () => {
          const ids = new Set(list.map((i) => i.id));
          const paths = new Set([].concat(...list.map((i) => i.copies || [])));
          for (const i of await Store.all('items')) if (ids.has(i.id) || (paths.has(i.path) && i.hash && list.some((x) => x.hash === i.hash))) await Sources.setShelf(i, select.value);
          view.group = null;
          return { message: 'Moved to ' + shelfLabel(select.value) + '.' };
        });
      }, 'primary')));
  }

  function pickFiles(directory, then) {
    const input = el('input', { type: 'file', multiple: true });
    if (directory) input.webkitdirectory = true;
    input.addEventListener('change', () => then(input.files));
    input.click();
  }
  /* Folders and files added here go into the File library (the database in use), keeping their folder structure,
     so the same items show in the Explorer, the File library and on these shelves. Without it, the Library keeps its own. */
  const FL = () => { const B = window.FileCraftBrowser; return B && B.addFolderFromHandle && B.addFolderFromFiles ? B : null; };
  const intoFileLibrary = async (lib, p) => {
    await Sources.syncFileCraft(p, true);
    if (window.FileCraftExplorer && window.FileCraftExplorer.refreshLinks) window.FileCraftExplorer.refreshLinks();
    return { message: 'Added ' + lib.name + ' (' + (lib.fileCount || 0) + ' files) to the File library. It shows here and in the Explorer, in its own folders.' };
  };
  const addFolder = () => {
    const B = FL();
    if (B && Sources.canPickFolders()) task(async (p) => intoFileLibrary(await B.addFolderFromHandle(await window.showDirectoryPicker({ mode: 'read' }), '', () => {}), p));
    /* Without folder access (plain http, some browsers) the File library would have to copy every byte into the
       browser: a whole eBook collection can crash the tab. The Library follows the picked files instead, copying nothing. */
    else if (Sources.canPickFolders()) task((p) => Sources.addFolder(p));
    else pickFiles(true, (f) => task((p) => Sources.addFiles(f, p)));
  };
  const addFiles = () => {
    pickFiles(false, (f) => task((p) => Sources.addFiles(f, p)));   // followed where they are; nothing is copied into the browser
  };

  /* ---------- actions: other apps can add their own through FileCraftLibCore ---------- */
  Core.registerAction({
    id: 'read', label: 'Read', order: 10,
    test: (i) => !Core.AUDIO.test(i.name) && !Core.VIDEO.test(i.name) && READABLE.includes(i.ext),
    run: async (item) => {
      const blob = await Sources.blobFor(item, true);
      /* A cover you attached or found is not inside the file, so the reader puts it in front as the first page. */
      const Art = window.FileCraftArt;
      const flag = Art ? await Art.flagOf(item, 'front').catch(() => null) : null;
      const cover = flag === 'attached' || flag === 'found' ? await Art.get(item, 'front').catch(() => null) : null;
      window.FileCraftReader.open({
        name: item.name, title: item.title, blob, rtl: item.rtl, cover,
        state: await Store.get('state', Sources.stateKey(item)),
        onSave: (s) => saveState(item, s),
        actions: readerActions(item),
        /* If this format will not open, the book's other formats (same card) are offered, or opened when there is one. */
        alternatives: (() => {
          const entry = items.find((e) => Core.formatsOf(e).some((f) => f.id === item.id)) || item;
          return Core.formatsOf(entry).filter((f) => f.id !== item.id).map((f) => everyItem.get(f.id) || (f.of ? Object.assign({}, entry, { id: f.id, ext: f.ext, path: f.path, name: f.path.split('/').pop(), formats: null }) : null))
            .filter(Boolean).map((it) => ({ label: String(it.ext || '').toUpperCase(), open: () => primary(it) }));
        })(),
        onFail: (e) => { if (e && /DRM/.test(e.message || '')) { drmSeen[Sources.stateKey(item)] = 'DRM'; try { localStorage.setItem(DRM_KEY, JSON.stringify(drmSeen)); } catch (err) { /* fine */ } } },
        onClose: () => {
          render();
          const next = progress[item.id] && progress[item.id].done && Core.nextInSeries(items, item);
          if (next) { say('Next in series: ' + next.title + ' '); statusEl.append(btn('Read it', () => primary(next))); }
        },
      });
      say('');
    },
  });

  Core.registerAction({
    id: 'play', label: 'Play', order: 10,
    test: (i) => i.shelf === 'music' || i.shelf === 'video' || Core.AUDIO.test(i.name) || Core.VIDEO.test(i.name),
    run: async (item, list) => {
      const key = (item.shelf === 'music' ? item.album : item.series) || '';
      const queue = list || (key ? items.filter((x) => x.shelf === item.shelf && ((x.shelf === 'music' ? x.album : x.series) || '') === key).sort(Core.seriesOrder) : [item]);
      say('');
      await window.FileCraftPlayer.play({
        queue, index: Math.max(0, queue.findIndex((x) => x.id === item.id)),
        getUrl: Sources.mediaUrl,
        state: (i) => Store.get('state', Sources.stateKey(i)),
        onSave: saveState,
        onClose: () => { if (!box.hidden) render(); },
      });
    },
  });

  if (Catalogue) Core.registerAction({
    id: 'dewey', label: 'Dewey number…', order: 40,
    test: (i) => i.shelf !== 'music' && i.shelf !== 'video' && !Core.AUDIO.test(i.name) && !Core.VIDEO.test(i.name),
    run: async (item) => { say(''); await Catalogue.edit(item, render); },
  });

  /* Section: where the book is organized, with the reason; set one by hand and it stays, whatever the rules say. */
  const Sections = window.FileCraftSections || null;
  if (Catalogue && Sections) Core.registerAction({
    id: 'section', label: 'Section…', order: 41,
    test: (i) => i.shelf !== 'music' && i.shelf !== 'video' && !Core.AUDIO.test(i.name) && !Core.VIDEO.test(i.name),
    run: async (item) => {
      say('');
      const saved = (await Catalogue.read(item)) || {};
      const auto = Sections.sectionOf(Object.assign({}, item, { section: '' }));
      const select = el('select', { 'aria-label': 'Section' },
        el('option', { value: '', text: 'Automatic: ' + auto.name }),
        ...Sections.SECTIONS.map((s) => el('option', { value: s.id, text: s.name })));
      select.value = saved.section || '';
      const d = dialog('Section: ' + item.title,
        el('p', { class: 'lib-facts', text: 'Automatic choice: ' + auto.name + ' (' + auto.why + ').' }),
        item.lcc ? el('p', { class: 'lib-facts', text: 'Library of Congress call number: ' + item.lcc }) : null,
        item.bisac && item.bisac.length ? el('p', { class: 'lib-facts', text: 'Library of Congress subjects: ' + item.bisac.concat(item.lcsh || []).join(' · ') }) : null,
        el('label', {}, el('span', { text: 'Section' }), select),
        el('div', { class: 'lib-actions' }, btn('Save', async () => {
          const now = await Catalogue.save(item, { section: select.value });
          if (!select.value) delete item.section;
          Catalogue.apply(item, now);
          d.close();
          render();
          say('“' + item.title + '” is in ' + item.sectionName + (select.value ? ' (set by you).' : ' (automatic).'));
        }, 'primary')));
    },
  });

  const asFile = async (item) => new File([await Sources.blobFor(item, true)], item.name, { lastModified: item.mtime || Date.now() });

  Core.registerAction({
    id: 'inspect', label: 'Show in Files (inspect, convert, extract)', order: 50,
    test: () => true,
    run: async (item) => {
      const file = await asFile(item);
      window.FileCraftPlayer.stop();
      hide();
      window.dispatchEvent(new CustomEvent('fc-open-file', { detail: { file, name: file.name, lastModified: file.lastModified, fullPath: item.path, fromLibrary: true } }));
    },
  });

  Core.registerAction({
    id: 'save', label: 'Save a copy', order: 60,
    test: () => true,
    run: async (item) => {
      const url = URL.createObjectURL(await asFile(item));
      el('a', { href: url, download: item.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      say('');
    },
  });

  Core.registerAction({
    id: 'share', label: 'Send to another app', order: 70,
    test: (i) => !!(navigator.canShare && navigator.canShare({ files: [new File([''], i.name, { type: 'text/plain' })] })),
    run: async (item) => {
      await navigator.share({ files: [await asFile(item)], title: item.title });
      say('');
    },
  });

  /* the book's ⋯ menu, for the reader's top bar (Covers and spine and Dewey shown as buttons) */
  function readerActions(item) {
    const list = Core.actionsFor(item).filter((a) => a.id !== 'read' && a.id !== 'play').map((a) => ({
      label: a.label, quick: a.id === 'art' || a.id === 'dewey', closeFirst: a.id === 'inspect',
      run: () => runAction(a, item),
    }));
    list.push({ label: 'Move to shelf…', run: () => moveDialog([item], item.title) });
    list.push({ label: 'Mark as finished', title: 'Mark this book as read (or unread again)', run: async () => {
      const st = progress[item.id] || {};
      await saveState(item, { done: !st.done, fraction: st.done ? 0 : 1, pos: st.pos || null });
      say(st.done ? 'Marked as unread.' : 'Marked as finished.');
    } });
    return list;
  }

  async function runAction(action, item, list) {
    say('Opening ' + item.title + '…');
    try { await action.run(item, list); }
    catch (e) { say(e && e.name === 'AbortError' ? '' : (e && e.message) || String(e)); }
  }
  function primary(item) {
    const a = Core.actionsFor(item)[0];
    if (a) runAction(a, item);
  }

  function dialog(title, ...content) {
    const d = el('dialog', { class: 'lib-dialog' },
      el('h3', { text: title }), ...content, el('div', { class: 'lib-dialog-foot' }, btn('Close', () => d.close())));
    d.addEventListener('close', () => d.remove());
    box.append(d);
    if (window.FileCraftWindow) window.FileCraftWindow.dress(d);
    d.showModal();
    return d;
  }

  function itemMenu(item) {
    const state = progress[item.id];
    const facts = [item.author || item.artist, item.series || item.album, item.year, (item.formats || [item.ext]).join(', ').toUpperCase(), item.path,
      places(item) ? 'Found in: ' + places(item) : '',
      item.copies ? 'Identical copies: ' + item.copies.join(', ') : '']
      .filter(Boolean).join(' · ');
    const where = storage(item);
    const d = dialog(item.title,
      el('p', { class: 'lib-tags' }, el('span', { class: 'lib-tag', text: shelfLabel(item.shelf) }), el('span', { class: 'fc-tsave ' + where.cls, text: where.text })),
      el('p', { class: 'lib-facts', text: facts }),
      el('div', { class: 'lib-actions' }, ...Core.actionsFor(item).map((a) => btn(a.label, () => { d.close(); runAction(a, item); })),
        btn('Move to shelf…', () => { d.close(); moveDialog([item], item.title); }),
        state ? btn(state.done ? 'Mark as unread' : 'Mark as finished', async () => {
          d.close();
          await saveState(item, { done: !state.done, fraction: state.done ? 0 : 1, pos: state.done ? null : state.pos });
          render();
        }) : null));
  }

  /* ---------- sources and connections ---------- */
  function sourcesDialog() {
    const rows = sources.map((s) => el('div', { class: 'lib-source' },
      el('div', {}, el('b', { text: s.name }), el('small', { text: (s.count || 0) + ' items' + (s.type === 'files' ? ' · needs choosing again after a reload' : Sources.isLinked(s) ? ' · follows FileCraft' : '') })),
      s.type === 'picked'
        ? null
        : s.type === 'files'
          ? btn('Choose again', () => { d.close(); pickFiles(true, (f) => task((p) => Sources.addFiles(f, p))); })
          : btn('Rescan', () => { d.close(); task(async (p) => { await Sources.rescan(s, p); return s; }); }),
      Sources.isLinked(s) ? null : btn('Remove', async () => { d.close(); await Sources.forget(s.id); await reload(); say('Removed ' + s.name + '. Your files were not touched.'); })));
    const d = dialog('Sources',
      rows.length ? el('div', {}, ...rows) : el('p', { text: 'No sources yet.' }),
      el('h4', { text: 'Other apps' }),
      el('p', { class: 'lib-facts', text: 'Calibre, Kodi and ComicInfo details are read automatically when you add their folders. Nothing is ever written to them.' }),
      el('div', { class: 'lib-actions' },
        btn('Import iTunes / Apple Music XML', () => { d.close(); importItunes(); }),
        btn('Connect a library server', () => { d.close(); connectDialog(); }),
        btn('Add this computer’s FileCraft catalog', () => { d.close(); task((p) => Sources.addServer(p)); })));
  }

  function importItunes() {
    const input = el('input', { type: 'file', accept: '.xml' });
    input.addEventListener('change', async () => {
      if (!input.files[0]) return;
      try {
        const matched = Sources.applyItunes(items, await input.files[0].text());
        await Store.putItems(items);
        render();
        say(matched ? 'Added iTunes details to ' + matched + ' tracks.' : 'No tracks in that file match your music. Add the music folder first.');
      } catch (e) { say(e.message); }
    });
    input.click();
  }

  const SERVER_TYPES = [['opds', 'OPDS (Calibre content server, Komga, Kavita)'], ['jellyfin', 'Jellyfin'], ['plex', 'Plex'], ['audiobookshelf', 'Audiobookshelf']];

  function connectDialog() {
    const type = el('select', {}, ...SERVER_TYPES.map(([v, t]) => el('option', { value: v, text: t })));
    const url = el('input', { type: 'url', placeholder: 'http://your-server:port/path', autocomplete: 'off', required: true });
    const user = el('input', { autocomplete: 'off' });
    const password = el('input', { type: 'password', autocomplete: 'off' });
    const token = el('input', { type: 'password', autocomplete: 'off' });
    const proxy = el('input', { type: 'checkbox' });
    const field = (label, input) => el('label', {}, el('span', { text: label }), input);
    const userF = field('User name (optional)', user), passF = field('Password (optional)', password), tokenF = field('API key or token', token);
    const sync = () => {
      const opds = type.value === 'opds';
      userF.hidden = passF.hidden = !opds;
      tokenF.hidden = opds;
    };
    type.addEventListener('change', sync);
    const d = dialog('Connect a library server',
      el('p', { class: 'lib-facts', text: 'Read-only. FileCraft contacts only the address you type, and keeps the sign-in details in this browser on this device.' }),
      field('Type', type), field(' Address', url), userF, passF, tokenF,
      el('label', { class: 'lib-check' }, proxy, el('span', { text: 'Relay through this computer’s FileCraft server (if the browser is blocked)' })),
      el('div', { class: 'lib-actions' }, btn('Connect', () => {
        if (!url.value || !url.checkValidity()) { url.reportValidity(); return; }
        const config = { type: type.value, url: url.value.trim(), username: user.value, password: password.value, token: token.value.trim(), viaProxy: proxy.checked };
        d.close();
        task((p) => Sources.addRemote(config, p));
      }, 'primary')));
    sync();
  }

  /* ---------- drawing ---------- */
  function paintCover(node, item) {
    node.dataset.id = item.id;
    const url = coverUrls.get(item.id);
    badge(node, item.id);
    if (url) node.style.backgroundImage = 'url("' + url + '")';
    else observer.observe(node);
  }
  /* Where the picture came from, worked out once per item. */
  function badge(node, id) {
    const flag = artFlags.get(id);
    if (flag) node.dataset.art = window.FileCraftArtModel.FLAGS[flag];
  }
  /* The same book in another format: title (as on the spine, letters and digits only) + author. */
  const workKey = (i) => String(window.FileCraftLibCore ? window.FileCraftLibCore.spineTitle(i.title) : i.title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') + '|' + String(i.author || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  async function flagFor(item) {
    if (!artFlags.has(item.id) && window.FileCraftArt) artFlags.set(item.id, await window.FileCraftArt.flagOf(item).catch(() => 'unknown'));
    return artFlags.get(item.id);
  }
  /* Filtering or sorting by source needs every flag first; draws again when they are in. */
  let flagging = false;
  function needFlags(list) {
    const missing = list.filter((i) => !artFlags.has(i.id));
    if (!missing.length) return false;
    if (!flagging) {
      flagging = true;
      (async () => {
        try {
          for (const [n, item] of missing.entries()) {
            if (n % 20 === 0) say('Checking covers… ' + n + ' of ' + missing.length);
            await flagFor(item);
          }
          say('');
        } finally { flagging = false; }
        render();
      })();
    }
    return true;
  }
  const FLAG_ORDER = ['generated', 'unknown', 'found', 'attached', 'original'];
  const byFlag = (a, b) => FLAG_ORDER.indexOf(artFlags.get((a.group ? a.items[0] : a).id)) - FLAG_ORDER.indexOf(artFlags.get((b.group ? b.items[0] : b).id));
  async function loadCover(node) {
    const item = items.find((i) => i.id === node.dataset.id);
    if (!item) return;
    let blob = await Sources.coverFor(item).catch(() => null);
    /* No usable cover of its own (a PDF whose first page is text, say): show the cover of another format of the same
       book (same title and author: the EPUB of the same PDF). Shown only; nothing is saved, and the item's own picture wins. */
    if (!blob) {
      const k = workKey(item);
      for (const twin of items.filter((i) => i.id !== item.id && i.shelf === item.shelf && workKey(i) === k)) {
        blob = await Sources.coverFor(twin).catch(() => null);
        if (blob) { artFlags.set(item.id, await flagFor(twin)); node.title = 'Cover from the ' + String(twin.ext || '').toUpperCase() + ' copy of the same book'; break; }
      }
    }
    if (blob) {
      if (!coverUrls.has(item.id)) coverUrls.set(item.id, URL.createObjectURL(blob));
      node.style.backgroundImage = 'url("' + coverUrls.get(item.id) + '")';
      node.classList.add('has-art');
    }
    await flagFor(item);
    badge(node, item.id);
  }

  /* The status bar at the bottom: tile size, like the zoom in File Explorer (− / slider / +, Ctrl + mouse wheel). */
  const TILE_STORE = 'fc-lib-tile', TILE_MIN = 64, TILE_MAX = 360, TILE_BASE = 132;
  let tileSize = (() => { try { return Math.max(TILE_MIN, Math.min(TILE_MAX, Number(localStorage.getItem(TILE_STORE)) || TILE_BASE)); } catch (e) { return TILE_BASE; } })();
  let tileSlider = null, tileInfo = null;
  function setTile(px) {
    tileSize = Math.max(TILE_MIN, Math.min(TILE_MAX, Math.round(px)));
    if (box) box.style.setProperty('--tile', tileSize + 'px');
    if (tileSlider) tileSlider.value = String(tileSize);
    try { localStorage.setItem(TILE_STORE, String(tileSize)); } catch (e) { /* storage blocked */ }
    tileCount();
  }
  function tileCount() {
    if (!tileInfo || !body) return;
    const grid = body.querySelector('.lib-grid');
    const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 0;
    tileInfo.textContent = tileSize + ' px' + (cols ? ' · ' + cols + ' per row' : '');
  }
  function tileBar() {
    tileSlider = el('input', { type: 'range', min: String(TILE_MIN), max: String(TILE_MAX), step: '4', value: String(tileSize), 'aria-label': 'Tile size', title: 'Tile size (Ctrl + mouse wheel over the shelves does the same)', oninput: (e) => setTile(Number(e.target.value)) });
    tileInfo = el('span', { class: 'lib-tile-info' });
    const bar = el('footer', { class: 'lib-foot' },
      el('span', { class: 'lib-foot-fill' }),
      btn('−', () => setTile(tileSize / 1.2), 'lib-zoom'), tileSlider, btn('+', () => setTile(tileSize * 1.2), 'lib-zoom'),
      btn('Reset', () => setTile(TILE_BASE)), tileInfo);
    bar.querySelectorAll('.lib-zoom').forEach((b, i) => { b.title = i ? 'Bigger tiles, fewer per row' : 'Smaller tiles, more per row'; b.setAttribute('aria-label', b.title); });
    requestAnimationFrame(() => setTile(tileSize));
    body.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); setTile(tileSize * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
    window.addEventListener('resize', tileCount);
    return bar;
  }

  /* Under the title: every format this book has, with the number of identical copies, e.g. "EPUB · PDF ×2". */
  function formatLine(entry) {
    const seen = new Map();
    for (const f of Core.formatsOf(entry)) {
      const it = f.id === entry.id ? entry : everyItem.get(f.id);
      const n = 1 + (((it && it.copies) || (f.id === entry.id && entry.copies) || []).length);
      const ext = String(f.ext || '').toUpperCase();
      if (ext) seen.set(ext, (seen.get(ext) || 0) + n);
    }
    return [...seen].map(([ext, n]) => ext + (n > 1 ? ' ×' + n : '')).join(' · ') || String(entry.ext || '').toUpperCase();
  }

  function card(entry) {
    const isGroup = entry.group;
    const head = isGroup ? entry.items[0] : entry;
    const sub = isGroup ? entry.items.length + (entry.shelf === 'music' ? ' tracks' : ' in series') + (entry.artist || entry.author ? ' · ' + (entry.artist || entry.author) : '')
      : [entry.artist || entry.author, entry.date || entry.year, formatLine(entry)].filter(Boolean).join(' · ');
    const number = view.sort === 'dewey' && entry.dewey ? entry.dewey + (entry.deweySource === 'guessed' ? ' (guessed)' : '') + ' · ' : '';
    const cover = el('span', { class: 'lib-cover' + (coverUrls.has(head.id) ? ' has-art' : '') }, el('span', { text: entry.title }));
    /* Identical copies (same bytes) are counted on the format chip, e.g. PDF ×2; books and comics only (music/video keep the badge). */
    if (!isGroup && entry.copies && (head.shelf === 'music' || head.shelf === 'video')) cover.append(el('em', { class: 'lib-copies', text: '+' + entry.copies.length, title: 'Identical copies: ' + entry.copies.join(', ') }));
    const state = !isGroup && progress[entry.id];
    if (state && (state.fraction > 0 || state.done)) {
      const bar = el('i', { class: 'lib-progress' });
      bar.style.width = Math.round((state.done ? 1 : state.fraction) * 100) + '%';
      cover.append(bar);
    }
    paintCover(cover, head);
    const open = el('button', {
      type: 'button', class: 'lib-open', title: view.sort === 'section' ? (entry.sectionName || 'Unsorted') + ': ' + (entry.sectionWhy || '') : '',
      onclick: () => { if (isGroup) { view.group = entry.key; view.limit = PAGE; render(); } else primary(readable(entry)); },
    }, cover, el('b', { text: entry.title }), el('small', { text: number + sub }));
    /* One chip per format this book has (EPUB, PDF…); a 🚫 over a format locked with DRM. */
    if (!isGroup && head.shelf !== 'music' && head.shelf !== 'video') {
      const chips = el('span', { class: 'lib-formats' });
      for (const f of Core.formatsOf(entry)) {
        const it = f.id === entry.id ? entry : everyItem.get(f.id) || (f.of ? Object.assign({}, entry, { id: f.id, ext: f.ext, path: f.path, name: f.path.split('/').pop(), formats: null }) : null);
        if (!it) continue;
        const chip = el('span', { class: 'lib-fmt', role: 'button', tabindex: '0', text: String(it.ext || '').toUpperCase() });
        const go = (e) => { e.stopPropagation(); e.preventDefault(); if (drmOf(it)) say(chip.title); else primary(it); };
        chip.addEventListener('click', go);
        chip.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') go(e); });
        markChip(chip, it);
        const twins = it.copies || (it === entry ? entry.copies : null);
        if (twins && twins.length) chip.title = (chip.title ? chip.title + '\n' : '') + 'Identical copies: ' + twins.join(', ');   // the count is under the title
        chip.drmItem = it;
        chips.append(chip);
      }
      cover.append(chips);
      if (!drmWatch && body) drmWatch = new IntersectionObserver((seen) => {
        for (const s of seen) if (s.isIntersecting) { drmWatch.unobserve(s.target); for (const c of s.target.children) if (c.drmItem) checkDrm(c.drmItem, c); }
      }, { root: body });
      if (drmWatch) drmWatch.observe(chips);
    }
    const where = !isGroup && storage(entry);
    if (where) open.append(el('span', { class: 'fc-tsave ' + where.cls, text: where.text, title: 'Found in: ' + places(entry) }));
    const box = el('div', {
      class: 'lib-card' + (isGroup ? ' is-group' : '') + (head.shelf === 'music' ? ' square' : ''),
      oncontextmenu: isGroup ? null : (e) => { e.preventDefault(); itemMenu(entry); },
    }, open,
      isGroup ? null : el('button', { type: 'button', class: 'lib-more', title: 'More actions', 'aria-label': 'More actions for ' + entry.title, text: '⋯', onclick: () => itemMenu(entry) }));
    if (!isGroup && window.FileCraftArt) coverDrop(box, entry);
    return box;
  }

  /* Drop a picture on a card: it becomes that item's front cover (Attached), without opening anything.
     A picture file, or one dragged from another web page (if that site lets pages copy its pictures). */
  function coverDrop(node, item) {
    const wants = (e) => { const t = Array.from((e.dataTransfer && e.dataTransfer.types) || []); return t.includes('Files') || t.includes('text/uri-list') || t.includes('text/html'); };
    node.addEventListener('dragover', (e) => { if (!wants(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; node.classList.add('lib-drop-on'); });
    node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('lib-drop-on'); });
    node.addEventListener('drop', async (e) => {
      if (!wants(e)) return;
      e.preventDefault(); e.stopPropagation();
      node.classList.remove('lib-drop-on');
      const dt = e.dataTransfer;
      const file = Array.from(dt.files || []).find((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(f.name));
      let blob = file || null, credit = file ? file.name : '';
      if (!blob) {
        const html = dt.getData('text/html') || '';
        const m = /<img[^>]+src=["']([^"']+)["']/i.exec(html);
        const url = (m && m[1]) || (dt.getData('text/uri-list') || '').split(/\r?\n/).find((l) => l && !l.startsWith('#')) || '';
        if (!/^(https?:|data:image\/)/i.test(url)) { if (dt.files && dt.files.length) say('That is not a picture. Drop a JPG, PNG or WebP to make it the cover of ' + item.title + '.'); return; }
        say('Fetching the picture for ' + item.title + '…');
        try {
          const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          blob = await r.blob();
          if (!/^image\//.test(blob.type)) throw new Error('not a picture');
          credit = url;
        } catch (err) { say('That site does not let pages copy its pictures. Save the picture (right-click › Save image) and drop the file on the book instead.'); return; }
      }
      try {
        await window.FileCraftArt.set(item, 'front', blob, credit, { source: 'attached', link: /^https?:/.test(credit) ? credit : '' });
        say('Attached as the front cover of ' + item.title + '.');
      } catch (err) { say((err && err.message) || String(err)); }
    });
  }

  function spineOf(set) {
    const entry = set[0];
    const head = entry.group ? { ...entry.items[0], title: entry.title } : entry;
    const name = Core.spineTitle(entry.title);
    const label = entry.group ? name + ' (' + entry.items.length + ')' : name;
    const formats = Array.from(new Set([].concat(...set.map((e) => [].concat(...(e.items || [e]).map((i) => i.formats || [i.ext]))))));
    return window.FileCraftArt.spine(head, label, () => {
      if (entry.group) { view.group = entry.key; view.limit = PAGE; render(); } else if (set.length > 1) formatsMenu(name, set); else itemMenu(entry);
    }, formats);
  }
  /* A shared spine still opens each of its files separately. */
  function formatsMenu(name, set) {
    const d = dialog(name, ...set.map((item) => el('p', {},
      el('button', { type: 'button', class: 'btn sm', text: (item.formats || [item.ext]).join(', ').toUpperCase(), onclick: () => { d.close(); itemMenu(item); } }),
      el('small', { text: ' ' + item.path }))));
  }
  const grid = (entries) => view.spines && window.FileCraftArt
    ? el('div', { class: 'lib-shelf' }, ...Core.spineSets(entries).map(spineOf))
    : el('div', { class: 'lib-grid' }, ...entries.map(card));

  /* ---------- the pane can show only what is selected in the file list ---------- */
  const selection = () => (box.classList.contains('is-pane') && window.FileCraftSelection ? window.FileCraftSelection() : null);
  const selectionKey = (sel) => (sel ? sel.key + (sel.node && sel.node.loaded ? '+' : '') : '');
  const isAudio = (name) => Core.AUDIO.test(name);
  const COVER_NAME = /^(cover|folder|front|poster)\.(jpe?g|png|webp|gif)$/i;
  const folderCovers = new WeakMap();
  const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  let drawn = '', picked = '', followedFor = '', playing = null;

  function itemsIn(node) {
    const seen = new Map();
    for (const f of node.files || []) {
      const item = f.file && known.get(keyOf(f.name, f.size));
      if (item) seen.set(item.id, item);
    }
    return Array.from(seen.values());
  }

  /* A folder's picture: its own cover image, else the first cover inside it. */
  async function findCover(node, load, depth) {
    await load(node);
    const art = (node.files || []).find((f) => f.file && COVER_NAME.test(f.name));
    if (art) return art.file;
    for (const item of itemsIn(node).sort(Core.seriesOrder).slice(0, 3)) {
      const blob = await Sources.coverFor(item).catch(() => null);
      if (blob) return blob;
    }
    if (depth < 3) for (const dir of (node.dirs || []).slice(0, 4)) {
      const blob = await findCover(dir, load, depth + 1);
      if (blob) return blob;
    }
    return null;
  }

  async function loadFolderCover(cover) {
    const { node, load, done } = cover.folder;
    await load(node);
    done();
    if (!folderCovers.has(node)) {
      const blob = await findCover(node, load, 0).catch(() => null);
      if (!blob) return;
      folderCovers.set(node, URL.createObjectURL(blob));
    }
    cover.style.backgroundImage = 'url("' + folderCovers.get(node) + '")';
    cover.classList.add('has-art');
  }

  function folderCover(node, load, done) {
    const cover = el('span', { class: 'lib-cover' }, el('span', { text: node.name }));
    cover.folder = { node, load, done };
    observer.observe(cover);
    return cover;
  }

  function folderCard(dir, sel) {
    const sub = el('small', { text: 'Folder', title: 'Folder' });
    const holder = el('div', { class: 'lib-card is-group' });
    const update = () => {
      const files = (dir.files || []).filter((f) => f.file);
      const tracks = files.filter((f) => isAudio(f.name)).length;
      const c = Counts && Counts.nodeCounts(dir);
      sub.textContent = [dir.dirs.length ? count(dir.dirs.length, 'folder') : '', tracks ? count(tracks, 'track') : files.length ? count(files.length, 'file') : '', Counts && c ? Counts.treeOnly(c) : ''].filter(Boolean).join(' · ') || 'Empty';
      sub.title = sub.textContent;
      holder.classList.toggle('square', tracks > 0);
    };
    if (dir.loaded || dir.fcCounts) update();
    const cover = folderCover(dir, sel.load, update);
    holder.append(el('button', { type: 'button', class: 'lib-open', title: dir.name, onclick: () => sel.open(dir) }, cover, el('b', { text: dir.name }), sub));
    return holder;
  }

  /* A track plays on through the ones listed with it, tagged as an album or not. */
  const playFrom = (item, tracks) => runAction(Core.actionsFor(item)[0], item, tracks);

  function trackRow(item, at, tracks) {
    return el('li', { class: 'lib-track' + (item.id === playing ? ' is-playing' : ''), 'data-id': item.id, oncontextmenu: (e) => { e.preventDefault(); itemMenu(item); } },
      el('button', { type: 'button', class: 'lib-track-play', onclick: () => playFrom(item, tracks) },
        el('i', { text: item.index ? String(item.index) : '▶' }), el('b', { text: item.title }), el('small', { text: item.artist || item.ext.toUpperCase() })),
      el('button', { type: 'button', class: 'lib-track-more', title: 'More actions', 'aria-label': 'More actions for ' + item.title, text: '⋯', onclick: () => itemMenu(item) }));
  }

  function album(sel, tracks) {
    const head = tracks[0];
    const cover = folderCover(sel.node, sel.load, () => {});
    const c = Counts && Counts.nodeCounts(sel.node);
    const facts = [head.albumArtist || head.artist, head.year, Counts ? Counts.albumCount(tracks.length, c) : count(tracks.length, 'track')];
    return el('div', { class: 'lib-album' },
      el('div', { class: 'lib-card square lib-album-art' }, cover),
      el('div', { class: 'lib-album-info' },
        head.album && head.album !== sel.name ? el('h3', { text: head.album }) : null,
        el('p', { class: 'lib-facts', text: facts.filter(Boolean).join(' · ') }),
        btn('▶ Play album', () => playFrom(head, tracks), 'primary'),
        el('ol', { class: 'lib-tracks' }, ...tracks.map(trackRow))));
  }

  /* One preview, kept while the same file stays selected so a redraw does not restart it. */
  let peek = null;
  function previewFor(sel) {
    if (!peek || peek.key !== sel.key) {
      dropPreview();
      const made = window.FileCraftPreview && sel.file ? window.FileCraftPreview(sel.file) : null;
      peek = made && Object.assign(made, { key: sel.key });
    }
    return peek && peek.node;
  }
  function dropPreview() {
    if (peek) peek.destroy();
    peek = null;
  }

  function renderOne(sel) {
    const item = known.get(keyOf(sel.name, sel.size));
    if (!item) {
      const shelf = Core.shelfFor(sel.name, sel.name);
      const shown = previewFor(sel);
      body.append(el('p', { class: 'lib-empty', text: sel.name + (shelf ? ' is not in the Library yet.' : ' is not a book, comic, magazine, newspaper, track or video. File details shows what it is.') }));
      if (shown) body.append(el('div', { class: 'lib-one' }, shown));
      return shelf;
    }
    const state = progress[item.id];
    const label = (a) => (a.order === 10 && state && !state.done && state.fraction > 0
      ? 'Continue ' + (a.id === 'play' ? 'playing' : 'reading') + ' · ' + Math.max(1, Math.round(state.fraction * 100)) + '%'
      : a.label);
    body.append(el('div', { class: 'lib-one' },
      el('div', { class: 'lib-one-item' }, card(item),
        el('div', { class: 'lib-actions' }, ...Core.actionsFor(item).filter((a) => a.id !== 'inspect').map((a) => btn(label(a), () => runAction(a, item), a.order === 10 ? 'primary' : '')))),
      previewFor(sel)));
    return false;
  }

  /* Returns true when something in view should be in the library but is not read yet. */
  function renderFolder(sel) {
    const node = sel.node;
    const fc = Counts && Counts.nodeCounts(node);
    body.append(el('div', { class: 'lib-crumb' }, sel.up ? btn('‹ Up', sel.up) : null, el('h2', { text: sel.name }), fc ? el('small', { class: 'lib-facts lib-counts', text: Counts.describe(fc) }) : null));
    if (!node.loaded) {
      body.append(el('p', { class: 'lib-empty', text: 'Reading…' }));
      sel.load(node).then(() => { if (!box.hidden) render(); });
      return false;
    }
    const files = (node.files || []).filter((f) => f.file);
    const found = itemsIn(node).sort(Core.seriesOrder);
    const dirs = node.dirs || [];
    if (dirs.length) body.append(el('div', { class: 'lib-grid' }, ...dirs.map((d) => folderCard(d, sel))));
    if (found.length) {
      if (dirs.length) body.append(el('h2', { text: 'Files in this folder' }));
      body.append(found.every((i) => isAudio(i.name)) ? album(sel, found) : grid(found.slice(0, view.limit)));
      if (found.length > view.limit) body.append(btn('Show more (' + (found.length - view.limit) + ')', () => { view.limit += PAGE; render(); }));
    } else if (!dirs.length) {
      body.append(el('p', { class: 'lib-empty', text: files.length ? 'Nothing here to read or play. File details lists the ' + count(files.length, 'file') + '.' : 'This folder is empty.' }));
    }
    return files.some((f) => !known.has(keyOf(f.name, f.size)) && Core.shelfFor(f.name, f.name) && !/\.(txt|md|html?|xhtml)$/i.test(f.name));
  }

  function render() {
    requestAnimationFrame(tileCount);
    if (!box) return;
    if (Counts) Counts.bump();
    observer.disconnect();
    const here = selection();
    picked = here ? here.key : '';
    const sel = view.scope === 'selected' ? here : null;
    box.classList.toggle('is-scoped', !!sel);
    const scope = box.querySelector('.lib-scope');
    scope.hidden = !here;
    scope.textContent = sel ? 'Whole library' : 'Selected item';
    const key = selectionKey(sel);
    if (key !== drawn) { drawn = key; body.scrollTop = 0; }
    /* A search left over from the whole library has no say in what the selection shows. */
    if (sel && view.query) { view.query = ''; view.searched = false; box.querySelector('input[type="search"]').value = ''; }
    if (!sel || sel.node) dropPreview();
    if (sel) {
      body.replaceChildren();
      const missing = sel.node ? renderFolder(sel) : renderOne(sel);
      /* Newly listed files: read them into the library, which redraws when done. */
      if (missing && followedFor !== key) { followedFor = key; follow(); }
      return;
    }
    const counts = {};
    for (const i of items) counts[i.shelf] = (counts[i.shelf] || 0) + 1;
    tabs.replaceChildren(...[{ id: 'all', label: 'Home' }, ...Core.SHELVES].map((s) => el('button', {
      type: 'button', role: 'tab', 'aria-selected': String(view.shelf === s.id), 'data-shelf': s.id, title: s.hint || s.label,
      onclick: () => { view.shelf = s.id; view.group = null; view.limit = PAGE; render(); },
    }, s.label, s.id !== 'all' && counts[s.id] ? el('small', { text: String(counts[s.id]) }) : null)));

    body.replaceChildren();
    if (!items.length) {
      body.append(el('div', { class: 'lib-empty' },
        el('h2', { text: 'Your library is empty' }),
        el('p', { text: 'Add folders of music, films, books, comics, magazines or newspapers, or drop files here. Files stay where they are; nothing is uploaded.' }),
        el('p', { text: 'PDF and text files are shelved by folder name: put magazines under “Magazines” and newspapers under “Newspapers”.' }),
        Sources.canPickFolders() ? null : el('p', { text: 'This browser cannot remember folders, so you will choose them again after a reload.' }),
        el('div', { class: 'lib-actions' }, btn('Add a folder', addFolder, 'primary'), btn('Add files', addFiles))));
      return;
    }

    let shelfItems = view.shelf === 'all' ? items : items.filter((i) => i.shelf === view.shelf);
    if ((view.art || view.sort === 'art') && needFlags(shelfItems)) return;
    if (view.art) shelfItems = shelfItems.filter((i) => artFlags.get(i.id) === view.art);
    if (view.group) {
      const g = Core.group(shelfItems, 'title').find((x) => x.key === view.group);
      if (g) {
        body.append(el('div', { class: 'lib-crumb' }, btn('‹ Back', () => { view.group = null; render(); }), el('h2', { text: g.title }), btn('Move all to shelf…', () => moveDialog(g.items, g.title))), grid(g.items.filter((i) => Core.matches(i, view.query))));
        return;
      }
      view.group = null;
    }

    if (view.shelf === 'all' && !view.query && !view.art) {
      const going = Core.continueList(items, progress, 12);
      if (going.length) body.append(el('h2', { text: 'Continue' }), grid(going));
      for (const s of Core.SHELVES) {
        const recent = Core.group(items.filter((i) => i.shelf === s.id), 'added').slice(0, 8);
        if (recent.length) body.append(el('h2', {}, el('button', { type: 'button', class: 'lib-shelf-link', text: s.label + ' ›', onclick: () => { view.shelf = s.id; render(); } })), grid(recent));
      }
      return;
    }

    const found = shelfItems.filter((i) => Core.matches(i, view.query));
    const order = view.sort === 'art' ? 'title' : view.sort;
    if (view.stacks) return renderStacks(shelfItems, found, order);
    const entries = view.query ? Core.sortItems(found, order, view.reverse) : Core.group(found, order, view.reverse);
    if (view.sort === 'art') entries.sort((a, b) => (view.reverse ? -1 : 1) * byFlag(a, b));
    if (!entries.length) body.append(el('p', { class: 'lib-empty', text: view.query ? 'Nothing matches “' + view.query + '”.' : view.art ? 'No covers here are ' + window.FileCraftArtModel.FLAGS[view.art] + '.' : 'Nothing on this shelf yet.' }));
    /* Build 113: the number of matches for the search text. */
    if (view.query && found.length) body.append(el('p', { class: 'lib-facts lib-search-count', text: (Counts ? Counts.count(found.length, 'item') : count(found.length, 'item')) + ' for “' + view.query + '”.' }));
    if ((view.shelf !== 'all' || view.art) && entries.length && window.FileCraftFind) body.append(el('div', { class: 'lib-actions' }, btn('Find better art…', () => window.FileCraftFind.batch(entries))));
    /* A new shelf, search or order starts at the top again. */
    const listed = [view.shelf, view.query, view.sort, view.reverse, view.art].join('\u0001');
    if (listed !== view.listed) { view.listed = listed; view.from = 0; }
    if (view.from >= entries.length) view.from = 0;
    const bar = jumpBar(entries);
    if (bar) body.append(bar);
    if (view.from) {
      body.append(el('div', { class: 'lib-actions' }, btn('Show earlier (' + view.from + ')', () => {
        const from = Math.max(0, view.from - PAGE);
        view.limit += view.from - from;
        view.from = from;
        render();
      })));
    }
    const shown = entries.slice(view.from, view.from + view.limit);
    if (view.sort === 'section' || view.sort === 'subject') {
      if (window.FileCraftCatalogue) body.append(el('div', { class: 'lib-actions' }, btn('Find Dewey numbers…', () => Catalogue.batch(found, render))));
      /* One heading and shelf per section (or subject) on show, A–Z, the ones with nothing to go by last. Hover a book for why it is there. */
      for (let i = 0, end; i < shown.length; i = end) {
        const h = headingOf(shown[i]);
        for (end = i + 1; end < shown.length && headingOf(shown[end]) === h; end++);
        body.append(el('h2', { text: h }), grid(shown.slice(i, end)));
      }
    } else if (view.sort !== 'dewey') body.append(grid(shown));
    else {
      if (window.FileCraftCatalogue) body.append(el('div', { class: 'lib-actions' }, btn('Find Dewey numbers…', () => Catalogue.batch(found, render))));
      /* One heading and shelf for each class on show. */
      for (let i = 0, end; i < shown.length; i = end) {
        const cls = Catalogue.classOf(shown[i].dewey);
        for (end = i + 1; end < shown.length && Catalogue.classOf(shown[end].dewey) === cls; end++);
        body.append(el('h2', { text: Catalogue.className(cls) }), grid(shown.slice(i, end)));
      }
    }
    const more = entries.length - view.from - view.limit;
    if (more > 0) body.append(btn('Show more (' + more + ')', () => { view.limit += PAGE; render(); }));
  }

  /* A–Z, 0–9 and # buttons for the sorts that file by a name. */
  const LETTERS = ['#', '0–9', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  function jumpBar(entries) {
    if (view.sort === 'dewey' && entries.length) return classBar(entries);
    if ((view.sort === 'section' || view.sort === 'subject') && entries.length) return sectionBar(entries);
    if (!['title', 'author', 'series'].includes(view.sort) || !entries.length) return null;
    const firstAt = new Map();
    entries.forEach((e, i) => {
      const key = Core.sortKey(e, view.sort);
      if (!key) return;
      const letter = Core.letterOf(key);
      if (!firstAt.has(letter)) firstAt.set(letter, i);
    });
    return el('div', { class: 'lib-jump', role: 'toolbar', 'aria-label': 'Jump to a letter' },
      ...LETTERS.map((letter) => el('button', {
        type: 'button', text: letter, disabled: !firstAt.has(letter),
        onclick: () => { view.from = firstAt.get(letter); view.limit = PAGE; render(); body.scrollTop = 0; },
      })),
      el('button', { type: 'button', class: 'lib-jump-words', text: 'Ignored words…', onclick: ignoredWords }));
  }

  /* The heading a book files under in the chosen order: its section, subject, Dewey class, first letter or year. */
  function headingOf(e) {
    if (view.sort === 'section') return e.sectionId ? e.sectionName : 'Unsorted (nothing to go by yet: run Text, ISBN & Dewey)';
    if (view.sort === 'subject') return e.subject || 'No subject yet (run Text, ISBN & Dewey)';
    if (view.sort === 'dewey') return Catalogue ? Catalogue.className(Catalogue.classOf(e.dewey)) : '';
    if (view.sort === 'year') return String(e.date || e.year || '').slice(0, 4) || 'No year';
    if (['title', 'author', 'series'].includes(view.sort)) { const k = Core.sortKey(e, view.sort); return k ? Core.letterOf(k) : '#'; }
    return '';
  }

  /* ---------- the Stacks: one long shelf to walk, index cards from a search, pull a book to read it ---------- */
  let stacks = null;
  function stacksShelf() {
    if (stacks || !window.FileCraftStacks || !window.FileCraftArt) return stacks;
    stacks = window.FileCraftStacks.create({
      spine: (e, onClick) => window.FileCraftArt.spine(e, Core.spineTitle(e.title), onClick, e.formats || [e.ext]),
      heading: headingOf,
      open: (e) => primary(readable(e)),
    });
    return stacks;
  }
  /* The call number a school library puts on the spine label: the Dewey number over the author's first three letters. */
  function callNumber(e) {
    const who = Core.lastFirst(e.author || '') || Core.sortName(e.title || '');
    const cutter = who.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
    return { number: e.dewey ? e.dewey + (e.deweySource === 'guessed' ? '?' : '') : e.lcc ? e.lcc.split(' ')[0] : '', cutter };
  }
  /* A catalogue card, as in the wooden drawers: call number, author, title, publisher, year, numbered subjects. */
  function indexCard(e) {
    const call = callNumber(e);
    const subjects = [].concat(e.bisac || [], e.lcsh || []);
    return el('article', { class: 'lib-icard' },
      el('div', { class: 'lib-icard-call', title: call.number ? 'Call number: ' + (e.deweySource === 'guessed' ? 'Dewey number guessed from the name' : 'Dewey number') + ' over the author’s first three letters' : 'No call number yet' }, el('span', { text: call.number || '—' }), el('span', { text: call.cutter })),
      el('div', { class: 'lib-icard-body' },
        e.author ? el('div', { class: 'lib-icard-author', text: Core.lastFirst(e.author) }) : null,
        el('div', { class: 'lib-icard-title', text: e.title + (e.author ? ' / ' + e.author : '') + '.' }),
        (e.publisher || e.year) ? el('div', { text: [e.publisher, e.year].filter(Boolean).join(', ') + '.' }) : null,
        e.isbn ? el('div', { text: 'ISBN ' + e.isbn }) : null,
        subjects.length ? el('ol', { class: 'lib-icard-subjects' }, ...subjects.slice(0, 5).map((s) => el('li', { text: s }))) : null,
        el('div', { class: 'lib-icard-foot', text: [e.sectionName, e.lcc ? 'LC ' + e.lcc : '', String(e.ext || '').toUpperCase()].filter(Boolean).join(' · ') })),
      el('div', { class: 'lib-icard-actions' },
        btn('Find on shelf', () => { if (stacks) stacks.goTo(e.id); }),
        btn('Pull & read', () => { if (stacks) stacks.goTo(e.id, { pull: true }); }, 'primary')));
  }
  function renderStacks(shelfItems, found, order) {
    const shelfEl = stacksShelf();
    if (!shelfEl) { body.append(el('p', { class: 'lib-empty', text: 'The Stacks need the cover part, which is not loaded on this page.' })); return; }
    /* The whole shelf in order, not only the matches: a found book is seen with its neighbours, as on a real shelf. */
    const all = Core.sortItems(shelfItems, order, view.reverse);
    if (view.query) {
      const hits = Core.sortItems(found, order, view.reverse);
      body.append(el('p', { class: 'lib-facts lib-search-count', text: (hits.length ? count(hits.length, 'card') + ' for “' + view.query + '”' + (hits.length > 30 ? ': the first 30.' : '.') : 'No card matches “' + view.query + '”.') + ' Find on shelf takes you to the book; Pull & read opens it.' }),
        el('div', { class: 'lib-cards' }, ...hits.slice(0, 30).map(indexCard)));
    }
    body.append(shelfEl.el);
    shelfEl.show(all);
    if (view.query && found.length && view.stacksFor !== view.query) { view.stacksFor = view.query; setTimeout(() => shelfEl.goTo(Core.sortItems(found, order, view.reverse)[0].id), 60); }
  }

  /* The sections on show, for the Section sort: a button each, with how many books. */
  function sectionBar(entries) {
    const firstAt = new Map(), count = new Map();
    entries.forEach((e, i) => { const k = headingOf(e); if (!firstAt.has(k)) firstAt.set(k, i); count.set(k, (count.get(k) || 0) + (e.items ? e.items.length : 1)); });
    return el('div', { class: 'lib-jump', role: 'toolbar', 'aria-label': 'Jump to a ' + view.sort },
      ...[...firstAt.keys()].map((k) => {
        const name = k;
        return el('button', { type: 'button', text: name + ' ' + count.get(k), title: name + ': ' + count.get(k) + ' book' + (count.get(k) === 1 ? '' : 's'),
          onclick: () => { view.from = firstAt.get(k); view.limit = PAGE; render(); body.scrollTop = 0; } });
      }));
  }

  /* 000–900 and unclassified, for the Dewey sort. */
  function classBar(entries) {
    const firstAt = new Map();
    entries.forEach((e, i) => { const cls = Catalogue.classOf(e.dewey); if (!firstAt.has(cls)) firstAt.set(cls, i); });
    return el('div', { class: 'lib-jump', role: 'toolbar', 'aria-label': 'Jump to a Dewey class' },
      ...[...Catalogue.CLASSES.map((c) => c[0]), ''].map((cls) => el('button', {
        type: 'button', text: cls || 'Unclassified', title: Catalogue.className(cls), disabled: !firstAt.has(cls),
        onclick: () => { view.from = firstAt.get(cls); view.limit = PAGE; render(); body.scrollTop = 0; },
      })));
  }

  function ignoredWords() {
    const input = el('input', { type: 'text', value: Core.setArticles(readPref(WORDS_STORE) || Core.ARTICLES).join(', '), 'aria-label': 'Ignored leading words' });
    const save = (words) => {
      writePref(WORDS_STORE, words);
      Core.setArticles(words);
      d.close();
      render();
    };
    const d = dialog('Ignored words',
      el('p', { text: 'These words are skipped at the start of a title or name when sorting. Nothing is renamed. Add words for other languages, separated by commas, for example: le, la, les, l\', der, die, das, el, los, las.' }),
      input,
      el('div', { class: 'lib-actions' },
        btn('Save', () => save(input.value.split(',').map((w) => w.trim()).filter(Boolean)), 'primary'),
        btn('Use the English words', () => save(Core.ARTICLES))));
  }

  /* Searching looks through the whole library; clearing the search goes back to the selection. */
  function search_(query) {
    if (query && view.scope === 'selected' && selection()) {
      view.searched = true;
      view.scope = 'all';
      view.shelf = 'all';
      view.group = null;
    } else if (!query && view.searched) {
      view.searched = false;
      view.scope = 'selected';
    }
    view.query = query;
    view.limit = PAGE;
    render();
  }

  function build() {
    let timer = 0;
    const search = el('input', {
      type: 'search', placeholder: 'Search the library', 'aria-label': 'Search the library',
      oninput: (e) => { clearTimeout(timer); timer = setTimeout(() => search_(e.target.value.trim()), 150); },
    });
    const sort = el('select', { 'aria-label': 'Sort', onchange: (e) => { view.sort = e.target.value; writePref(SORT_STORE, { sort: view.sort, reverse: view.reverse }); render(); } },
      ...[['title', 'Title'], ['author', 'Author / artist'], ['series', 'Series'], ['dewey', 'Dewey number'], ['section', 'Section'], ['subject', 'Subject'], ['added', 'Newest files'], ['year', 'Year / issue date'], ['art', 'Cover source']].map(([v, t]) => el('option', { value: v, text: t })));
    sort.value = view.sort;
    const reverse = el('button', {
      type: 'button', class: 'btn sm lib-reverse', text: '⇅', title: 'Reverse order', 'aria-label': 'Reverse order', 'aria-pressed': String(view.reverse),
      onclick: () => { view.reverse = !view.reverse; reverse.setAttribute('aria-pressed', String(view.reverse)); writePref(SORT_STORE, { sort: view.sort, reverse: view.reverse }); render(); },
    });
    const artFilter = el('select', {
      'aria-label': 'Show covers', onchange: (e) => {
        view.art = e.target.value;
        view.limit = PAGE;
        if (view.art && view.scope === 'selected' && selection()) { view.scope = 'all'; view.group = null; }
        render();
      },
    }, el('option', { value: '', text: 'Any cover' }), ...Object.entries((window.FileCraftArtModel || {}).FLAGS || {}).map(([v, t]) => el('option', { value: v, text: t })));
    statusEl = el('div', { class: 'lib-status', role: 'status', 'aria-live': 'polite' });
    tabs = el('nav', { class: 'lib-tabs', role: 'tablist' });
    body = el('main', { class: 'lib-body' });
    box = el('div', { class: 'lib', role: 'dialog', 'aria-label': 'Library', hidden: true },
      el('header', { class: 'lib-bar' },
        btn('‹ Files', hide, 'lib-back'), el('b', { text: 'Library' }),
        btn('Whole library', () => { view.scope = view.scope === 'selected' ? 'all' : 'selected'; view.limit = PAGE; render(); }, 'lib-scope'), search, sort, reverse, artFilter,
        el('button', { type: 'button', class: 'btn sm', text: 'Spines', 'aria-pressed': 'false', onclick: (e) => { view.spines = !view.spines; e.target.setAttribute('aria-pressed', String(view.spines)); render(); } }),
        el('button', { type: 'button', class: 'btn sm', text: '🏛 Stacks', title: 'Walk the library: one long shelf in the chosen order (section, subject, title…) with dividers. Search gives index cards; pull a book off the shelf to read it, and it goes back when you close it.', 'aria-pressed': String(!!view.stacks), onclick: (e) => { view.stacks = !view.stacks; try { localStorage.setItem('fc-lib-stacks', view.stacks ? '1' : '0'); } catch (x) { /* private window */ } e.target.setAttribute('aria-pressed', String(view.stacks)); render(); } }),
        (() => {   /* spine lettering: a fine outline in the opposite colour (on reads better; off = plain) */
          const on = () => { try { return localStorage.getItem('fc-spine-outline') !== 'off'; } catch (e) { return true; } };
          const tick = el('input', { type: 'checkbox' }); tick.checked = on();
          document.documentElement.classList.toggle('fc-no-outline', !tick.checked);
          tick.addEventListener('change', () => { try { localStorage.setItem('fc-spine-outline', tick.checked ? 'on' : 'off'); } catch (e) { /* storage blocked */ } document.documentElement.classList.toggle('fc-no-outline', !tick.checked); render(); });
          return el('label', { class: 'lib-tick', title: 'Outline: spine lettering gets a fine outline in the opposite colour (white letters, black outline; black letters, white outline) so it stands out on any art' }, tick, ' Outline');
        })(),
        btn('Add folder', addFolder, 'primary'), btn('Add files', addFiles), btn('Sources', sourcesDialog)),
      tabs, statusEl, body, tileBar());
    box.firstChild.firstChild.setAttribute('aria-label', 'Close library, back to files');
    /* Keep drops and keys inside the Library away from the file inspector behind it. */
    let over = 0;
    const hasFiles = (e) => Array.from((e.dataTransfer && e.dataTransfer.types) || []).includes('Files');
    const lit = (on) => { if (!on) over = 0; box.classList.toggle('is-drop', on); };
    for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) box.addEventListener(type, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!hasFiles(e)) return;
      if (type === 'dragenter') { over++; lit(true); }
      else if (type === 'dragleave') { if (--over <= 0) lit(false); }
      else if (type === 'drop') {
        lit(false);
        if (box.querySelector('dialog[open]')) return say('Close the open window first, then drop again.');
        const dropped = takeDrop(e.dataTransfer);
        /* A tab under the pointer picks the shelf; otherwise the one being looked at. */
        const tab = e.target.closest && e.target.closest('[data-shelf]');
        handleDrop(dropped, tab ? tab.dataset.shelf : view.shelf);
      }
    });
    for (const type of ['paste', 'keydown']) box.addEventListener(type, (e) => e.stopPropagation());
    document.body.append(box);
    observer = new IntersectionObserver((found) => {
      for (const f of found) if (f.isIntersecting) { observer.unobserve(f.target); (f.target.folder ? loadFolderCover : loadCover)(f.target); }
    }, { root: body, rootMargin: '200px' });
  }

  /* The Library sits in the right-hand pane beside the file list; before any file is open it fills the window. */
  const app = document.getElementById('fc-app'), main = document.getElementById('fc-main');
  const VIEW_KEY = 'fc-lib-view';
  const remember = (on) => { try { localStorage.setItem(VIEW_KEY, on ? '1' : '0'); } catch (e) { /* private window */ } };
  const wanted = () => { try { return localStorage.getItem(VIEW_KEY) === '1'; } catch (e) { return false; } };
  const shown = () => !!box && !box.hidden;
  function place() {
    const host = app && !app.hidden ? main : null;
    const parent = host || document.body;
    if (box.parentNode !== parent) parent.appendChild(box);
    box.classList.toggle('is-pane', !!host);
    box.setAttribute('role', host ? 'region' : 'dialog');
    const open = shown();
    if (main) main.classList.toggle('show-lib', open && !!host);
    document.documentElement.classList.toggle('lib-open-page', open && !host);
    for (const [id, on] of [['fc-view-details', !(open && host)], ['fc-view-library', open && !!host]]) {
      const b = document.getElementById(id);
      if (b) b.setAttribute('aria-pressed', String(on));
    }
  }

  async function show() {
    if (!box) build();
    if (box.hidden) view.scope = 'selected';
    box.hidden = false;
    place();
    remember(true);
    try { await reload(); } catch (e) { say('The library could not be read: ' + e.message); return; }
    follow();
  }
  function hide() {
    if (!box) return;
    box.hidden = true;
    dropPreview();
    drawn = '';
    place();
    remember(false);
    window.dispatchEvent(new Event('fc-lib-hidden'));
  }

  window.addEventListener('fc-lib-playing', (e) => {
    playing = e.detail.id;
    if (box) for (const row of box.querySelectorAll('.lib-track')) row.classList.toggle('is-playing', row.dataset.id === playing);
  });

  window.addEventListener('fc-lib-art', (e) => {
    const url = coverUrls.get(e.detail.id);
    if (url) URL.revokeObjectURL(url);
    coverUrls.delete(e.detail.id);
    artFlags.delete(e.detail.id);
    render();
  });

  /* In the pane, bring it into view too: on a phone it sits below the file list. */
  const showHere = () => { show(); if (box.classList.contains('is-pane')) main.scrollIntoView({ block: 'nearest' }); };
  const on = (id, fn) => { const node = document.getElementById(id); if (node) node.addEventListener('click', fn); };
  on('fc-libmode-btn', () => (shown() && box.classList.contains('is-pane') ? hide() : showHere()));
  on('fc-view-library', showHere);
  on('fc-view-details', hide);
  /* Picking something else in the list moves the view to it. */
  window.addEventListener('fc-selection', () => {
    if (!shown()) return;
    const here = selection();
    if ((here ? here.key : '') !== picked) {
      view.scope = 'selected';
      view.limit = PAGE;
      if (!busy) say('');
      render();
    } else if (view.scope === 'selected' && selectionKey(here) !== drawn) render();
  });
  if (app) new MutationObserver(() => {
    if (shown()) place();
    else if (!app.hidden && wanted()) show();
  }).observe(app, { attributes: true, attributeFilter: ['hidden'] });
  if (location.hash === '#library' || (app && !app.hidden && wanted())) show();

  /* The file inspector hands over what is open or ticked there. items: app.js tree items
     ({ kind: 'root', entry } | { kind: 'folder', node } | { kind: 'file', node, fileRec }). */
  async function assign(items, load, entries, shelf) {
    await show();
    say('Reading…');
    const what = { picks: [], dirs: [], folderFiles: [], similar: [] };
    const walk = async (node, prefix) => {
      if (what.folderFiles.length >= 5000) return;
      await load(node);
      for (const f of node.files || []) {
        if (!f.file) continue;
        const copy = new File([f.file], f.name, { lastModified: f.mtime });
        Object.defineProperty(copy, 'webkitRelativePath', { value: prefix + f.name });
        what.folderFiles.push(copy);
      }
      for (const d of node.dirs || []) await walk(d, prefix + d.name + '/');
    };
    try {
      let siblings = [];
      for (const it of items) {
        const node = it.kind === 'folder' ? it.node : it.kind === 'root' && it.entry.type === 'folder' ? it.entry.node : null;
        if (node) {
          if (node.handle) what.dirs.push(node.handle);
          else await walk(node, node.name + '/');
        } else if (it.kind === 'file' && it.fileRec.file) {
          const dir = it.node.handle;
          what.picks.push({ file: it.fileRec.file, handle: dir ? await dir.getFileHandle(it.fileRec.name).catch(() => null) : null });
          siblings = (it.node.files || []).map((f) => f.file);
        } else if (it.kind === 'root' && it.entry.file) {
          what.picks.push({ file: it.entry.file, handle: it.entry.handle || null });
          siblings = (entries || []).filter((e) => e.type !== 'folder' && !e.hidden).map((e) => e.file);
        }
      }
      if (what.picks.length === 1 && !what.dirs.length && !what.folderFiles.length) {
        const own = what.picks[0].file;
        what.similar = siblings.filter((f) => f && f !== own && Core.similar(f.name, own.name));
      }
    } catch (e) { return say('Those files could not be read: ' + e.message); }
    say('');
    if (shelf) addNow(what, shelf);
    else addDialog(what, '');
  }

  /* The shelves a selection can go on: any for a folder, by file type otherwise. */
  function shelvesFor(items) {
    const names = [];
    for (const it of items) {
      if (it.kind === 'folder' || (it.kind === 'root' && it.entry.type === 'folder')) return Core.SHELVES;
      const name = it.kind === 'file' ? it.fileRec.name : it.entry.file && it.entry.file.name;
      if (name) names.push(name);
    }
    return Core.SHELVES.filter((s) => names.some((n) => Core.canShelve(n, s.id)));
  }

  /* The Read tab in File details: open the reader straight away, keeping the same place as the Library. */
  const canRead = (name) => /\.fb2\.zip$/i.test(name) || (READABLE.includes(Core.ext(name)) && !/\.zip$/i.test(name));
  async function read(file) {
    let item = null;
    try {
      await Sources.syncFileCraft(() => {});
      item = (await Store.all('items')).find((i) => i.name === file.name && i.size === file.size);
    } catch (e) { /* the reader still opens; the place is kept by name and size */ }
    const key = Sources.stateKey(item || { name: file.name, size: file.size });
    window.FileCraftReader.open({
      name: file.name, title: (item && item.title) || file.name, blob: file, rtl: item && item.rtl,
      state: await Store.get('state', key).catch(() => null),
      onSave: async (s) => {
        const next = Object.assign({}, await Store.get('state', key), s, { at: Date.now() });
        if (item) progress[item.id] = next;
        await Store.put('state', key, next);
      },
      onClose: () => { if (shown()) render(); },
    });
  }

  window.FileCraftLibrary = { show, hide, assign, shelvesFor, placed, openItem, canRead, read };
  /* What is already on the shelves, so the file list can say so before the Library is opened. */
  reload().catch(() => { /* no storage: badges fall back to the file name */ window.dispatchEvent(new CustomEvent('fc-lib-index')); });
})();
