/* Library mode screen: shelves, series, search, sources, actions. */
(function () {
  'use strict';

  const Core = window.FileCraftLibCore;
  const Store = window.FileCraftLibStore;
  const Sources = window.FileCraftLibSources;

  const READABLE = ['epub', 'pdf', 'cbz', 'cbt', 'cbr', 'cb7', 'fb2', 'fbz', 'zip', 'mobi', 'azw', 'azw3', 'prc', 'djvu', 'djv', 'txt', 'md', 'html', 'htm', 'xhtml'];
  const PAGE = 240;

  const view = { shelf: 'all', query: '', sort: 'title', group: null, limit: PAGE };
  let items = [], sources = [], progress = {}, box = null, body = null, statusEl = null, tabs = null, observer = null;
  const coverUrls = new Map();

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

  async function reload() {
    [items, sources] = await Promise.all([Store.all('items'), Store.all('sources')]);
    progress = {};
    for (const i of items) {
      const s = await Store.get('state', Sources.stateKey(i));
      if (s) progress[i.id] = s;
    }
    render();
  }

  async function saveState(item, patch) {
    const key = Sources.stateKey(item);
    const next = Object.assign({}, await Store.get('state', key), patch, { at: Date.now() });
    progress[item.id] = next;
    await Store.put('state', key, next);
  }

  /* Run a source task, showing progress and errors in the status line. */
  let busy = false;
  async function task(fn) {
    if (busy) return say('Please wait for the current scan to finish.');
    busy = true;
    try {
      say('Working…');
      const source = await fn(say);
      await reload();
      say(source && source.name ? 'Added ' + source.name + ': ' + source.count + ' items.' : '');
    } catch (e) {
      say(e && e.name === 'AbortError' ? '' : (e && e.message) || String(e));
    } finally { busy = false; }
  }

  function pickFiles(directory, then) {
    const input = el('input', { type: 'file', multiple: true });
    if (directory) input.webkitdirectory = true;
    input.addEventListener('change', () => then(input.files));
    input.click();
  }
  const addFolder = () => {
    if (Sources.canPickFolders()) task((p) => Sources.addFolder(p));
    else pickFiles(true, (f) => task((p) => Sources.addFiles(f, p)));
  };
  const addFiles = () => pickFiles(false, (f) => task((p) => Sources.addFiles(f, p)));

  /* ---------- actions: other apps can add their own through FileCraftLibCore ---------- */
  Core.registerAction({
    id: 'read', label: 'Read', order: 10,
    test: (i) => i.shelf !== 'music' && i.shelf !== 'video' && READABLE.includes(i.ext),
    run: async (item) => {
      const blob = await Sources.blobFor(item, true);
      window.FileCraftReader.open({
        name: item.name, title: item.title, blob, rtl: item.rtl,
        state: await Store.get('state', Sources.stateKey(item)),
        onSave: (s) => saveState(item, s),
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
    test: (i) => i.shelf === 'music' || i.shelf === 'video',
    run: async (item) => {
      const key = (item.shelf === 'music' ? item.album : item.series) || '';
      const queue = key ? items.filter((x) => x.shelf === item.shelf && ((x.shelf === 'music' ? x.album : x.series) || '') === key).sort(Core.seriesOrder) : [item];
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

  const asFile = async (item) => new File([await Sources.blobFor(item, true)], item.name, { lastModified: item.mtime || Date.now() });

  Core.registerAction({
    id: 'inspect', label: 'Inspect or extract in FileCraft', order: 50,
    test: () => true,
    run: async (item) => {
      const file = await asFile(item);
      window.FileCraftPlayer.stop();
      hide();
      window.dispatchEvent(new CustomEvent('fc-open-file', { detail: { file, name: file.name, lastModified: file.lastModified, fullPath: item.path } }));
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

  async function runAction(action, item) {
    say('Opening ' + item.title + '…');
    try { await action.run(item); }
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
    d.showModal();
    return d;
  }

  function itemMenu(item) {
    const state = progress[item.id];
    const facts = [item.author || item.artist, item.series || item.album, item.year, (item.formats || [item.ext]).join(', ').toUpperCase(), item.path]
      .filter(Boolean).join(' · ');
    const d = dialog(item.title, el('p', { class: 'lib-facts', text: facts }),
      el('div', { class: 'lib-actions' }, ...Core.actionsFor(item).map((a) => btn(a.label, () => { d.close(); runAction(a, item); })),
        state ? btn(state.done ? 'Mark as unread' : 'Mark as finished', async () => {
          d.close();
          await saveState(item, { done: !state.done, fraction: state.done ? 0 : 1, pos: state.done ? null : state.pos });
          render();
        }) : null));
  }

  /* ---------- sources and connections ---------- */
  function sourcesDialog() {
    const rows = sources.map((s) => el('div', { class: 'lib-source' },
      el('div', {}, el('b', { text: s.name }), el('small', { text: (s.count || 0) + ' items' + (s.type === 'files' ? ' · needs choosing again after a reload' : '') })),
      s.type === 'files'
        ? btn('Choose again', () => { d.close(); pickFiles(true, (f) => task((p) => Sources.addFiles(f, p))); })
        : btn('Rescan', () => { d.close(); task(async (p) => { await Sources.rescan(s, p); return s; }); }),
      btn('Remove', async () => { d.close(); await Sources.forget(s.id); await reload(); say('Removed ' + s.name + '. Your files were not touched.'); })));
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
    if (url) node.style.backgroundImage = 'url("' + url + '")';
    else observer.observe(node);
  }
  async function loadCover(node) {
    const item = items.find((i) => i.id === node.dataset.id);
    if (!item) return;
    const blob = await Sources.coverFor(item).catch(() => null);
    if (!blob) return;
    if (!coverUrls.has(item.id)) coverUrls.set(item.id, URL.createObjectURL(blob));
    node.style.backgroundImage = 'url("' + coverUrls.get(item.id) + '")';
    node.classList.add('has-art');
  }

  function card(entry) {
    const isGroup = entry.group;
    const head = isGroup ? entry.items[0] : entry;
    const sub = isGroup ? entry.items.length + (entry.shelf === 'music' ? ' tracks' : ' in series') + (entry.artist || entry.author ? ' · ' + (entry.artist || entry.author) : '')
      : [entry.artist || entry.author, entry.date || entry.year].filter(Boolean).join(' · ') || entry.ext.toUpperCase();
    const cover = el('span', { class: 'lib-cover' + (coverUrls.has(head.id) ? ' has-art' : '') }, el('span', { text: entry.title }));
    const state = !isGroup && progress[entry.id];
    if (state && (state.fraction > 0 || state.done)) {
      const bar = el('i', { class: 'lib-progress' });
      bar.style.width = Math.round((state.done ? 1 : state.fraction) * 100) + '%';
      cover.append(bar);
    }
    paintCover(cover, head);
    const open = el('button', {
      type: 'button', class: 'lib-open',
      onclick: () => { if (isGroup) { view.group = entry.key; view.limit = PAGE; render(); } else primary(entry); },
    }, cover, el('b', { text: entry.title }), el('small', { text: sub }));
    return el('div', { class: 'lib-card' + (isGroup ? ' is-group' : '') + (head.shelf === 'music' ? ' square' : '') }, open,
      isGroup ? null : el('button', { type: 'button', class: 'lib-more', title: 'More actions', 'aria-label': 'More actions for ' + entry.title, text: '⋯', onclick: () => itemMenu(entry) }));
  }

  function spineOf(entry) {
    const head = entry.group ? { ...entry.items[0], title: entry.title } : entry;
    const label = entry.group ? entry.title + ' (' + entry.items.length + ')' : entry.title;
    return window.FileCraftArt.spine(head, label, () => {
      if (entry.group) { view.group = entry.key; view.limit = PAGE; render(); } else itemMenu(entry);
    });
  }
  const grid = (entries) => view.spines && window.FileCraftArt
    ? el('div', { class: 'lib-shelf' }, ...entries.map(spineOf))
    : el('div', { class: 'lib-grid' }, ...entries.map(card));

  function render() {
    if (!box) return;
    observer.disconnect();
    const counts = {};
    for (const i of items) counts[i.shelf] = (counts[i.shelf] || 0) + 1;
    tabs.replaceChildren(...[{ id: 'all', label: 'Home' }, ...Core.SHELVES].map((s) => el('button', {
      type: 'button', role: 'tab', 'aria-selected': String(view.shelf === s.id),
      onclick: () => { view.shelf = s.id; view.group = null; view.limit = PAGE; render(); },
    }, s.label, s.id !== 'all' && counts[s.id] ? el('small', { text: String(counts[s.id]) }) : null)));

    body.replaceChildren();
    if (!items.length) {
      body.append(el('div', { class: 'lib-empty' },
        el('h2', { text: 'Your library is empty' }),
        el('p', { text: 'Add folders of music, films, books, comics, magazines or newspapers. Files stay where they are; nothing is uploaded.' }),
        el('p', { text: 'PDF and text files are shelved by folder name: put magazines under “Magazines” and newspapers under “Newspapers”.' }),
        Sources.canPickFolders() ? null : el('p', { text: 'This browser cannot remember folders, so you will choose them again after a reload.' }),
        el('div', { class: 'lib-actions' }, btn('Add a folder', addFolder, 'primary'), btn('Add files', addFiles))));
      return;
    }

    const shelfItems = view.shelf === 'all' ? items : items.filter((i) => i.shelf === view.shelf);
    if (view.group) {
      const g = Core.group(shelfItems, 'title').find((x) => x.key === view.group);
      if (g) {
        body.append(el('div', { class: 'lib-crumb' }, btn('‹ Back', () => { view.group = null; render(); }), el('h2', { text: g.title })), grid(g.items.filter((i) => Core.matches(i, view.query))));
        return;
      }
      view.group = null;
    }

    if (view.shelf === 'all' && !view.query) {
      const going = Core.continueList(items, progress, 12);
      if (going.length) body.append(el('h2', { text: 'Continue' }), grid(going));
      for (const s of Core.SHELVES) {
        const recent = Core.group(items.filter((i) => i.shelf === s.id), 'added').slice(0, 8);
        if (recent.length) body.append(el('h2', {}, el('button', { type: 'button', class: 'lib-shelf-link', text: s.label + ' ›', onclick: () => { view.shelf = s.id; render(); } })), grid(recent));
      }
      return;
    }

    const found = shelfItems.filter((i) => Core.matches(i, view.query));
    const entries = view.query ? Core.sortItems(found, view.sort) : Core.group(found, view.sort);
    if (!entries.length) body.append(el('p', { class: 'lib-empty', text: view.query ? 'Nothing matches “' + view.query + '”.' : 'Nothing on this shelf yet.' }));
    body.append(grid(entries.slice(0, view.limit)));
    if (entries.length > view.limit) body.append(btn('Show more (' + (entries.length - view.limit) + ')', () => { view.limit += PAGE; render(); }));
  }

  function build() {
    let timer = 0;
    const search = el('input', {
      type: 'search', placeholder: 'Search the library', 'aria-label': 'Search the library',
      oninput: (e) => { clearTimeout(timer); timer = setTimeout(() => { view.query = e.target.value.trim(); view.limit = PAGE; render(); }, 150); },
    });
    const sort = el('select', { 'aria-label': 'Sort', onchange: (e) => { view.sort = e.target.value; render(); } },
      ...[['title', 'Title'], ['author', 'Author / artist'], ['added', 'Newest files'], ['year', 'Year / issue date']].map(([v, t]) => el('option', { value: v, text: t })));
    statusEl = el('div', { class: 'lib-status', role: 'status', 'aria-live': 'polite' });
    tabs = el('nav', { class: 'lib-tabs', role: 'tablist' });
    body = el('main', { class: 'lib-body' });
    box = el('div', { class: 'lib', role: 'dialog', 'aria-label': 'Library', hidden: true },
      el('header', { class: 'lib-bar' },
        btn('✕', hide), el('b', { text: 'Library' }), search, sort,
        el('button', { type: 'button', class: 'btn sm', text: 'Spines', 'aria-pressed': 'false', onclick: (e) => { view.spines = !view.spines; e.target.setAttribute('aria-pressed', String(view.spines)); render(); } }),
        btn('Add folder', addFolder, 'primary'), btn('Add files', addFiles), btn('Sources', sourcesDialog)),
      tabs, statusEl, body);
    box.firstChild.firstChild.setAttribute('aria-label', 'Close library');
    /* Keep drops and keys inside the Library away from the file inspector behind it. */
    for (const type of ['dragenter', 'dragover', 'drop']) box.addEventListener(type, (e) => { e.preventDefault(); e.stopPropagation(); });
    for (const type of ['paste', 'keydown']) box.addEventListener(type, (e) => e.stopPropagation());
    document.body.append(box);
    observer = new IntersectionObserver((found) => {
      for (const f of found) if (f.isIntersecting) { observer.unobserve(f.target); loadCover(f.target); }
    }, { root: body, rootMargin: '200px' });
  }

  async function show() {
    if (!box) build();
    box.hidden = false;
    document.documentElement.classList.add('lib-open-page');
    try { await reload(); } catch (e) { say('The library could not be read: ' + e.message); }
  }
  function hide() {
    if (!box) return;
    box.hidden = true;
    document.documentElement.classList.remove('lib-open-page');
  }

  window.addEventListener('fc-lib-art', (e) => {
    const url = coverUrls.get(e.detail.id);
    if (url) URL.revokeObjectURL(url);
    coverUrls.delete(e.detail.id);
    render();
  });

  const opener = document.getElementById('fc-libmode-btn');
  if (opener) opener.addEventListener('click', show);
  if (location.hash === '#library') show();

  window.FileCraftLibrary = { show, hide };
})();
