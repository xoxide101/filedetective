/* Library sources: folders, chosen files, the local FileCraft server and other
   library servers. Every source is read-only. API: window.FileCraftLibSources */
(function (root) {
  'use strict';

  const Core = root.FileCraftLibCore;
  const Imports = root.FileCraftLibImports;
  const Store = root.FileCraftLibStore;

  const MAX_ITEMS = 60000;
  const TAG_HEAD = 512 * 1024;
  const IMAGE = /\.(jpe?g|png|webp|gif)$/i;
  const ITUNES = /^(itunes( music)?( library)?|library)\.xml$/i;

  const memoryFiles = new Map(); // sourceId -> Map(path -> File), for chosen files
  const sessionHandles = new Map(); // sourceId -> directory handle

  const newId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const dirOf = (p) => p.slice(0, p.lastIndexOf('/') + 1);
  const stateKey = (item) => (item.remoteId != null ? item.source + ':' + item.remoteId : String(item.path || item.name).toLowerCase() + '|' + (item.size || 0));

  /* ---------- entries: one shape for every kind of source ---------- */
  function fileEntry(path, file) {
    return {
      path, name: file.name, size: file.size, mtime: file.lastModified || 0,
      blob: async () => file,
      head: async (n) => new Uint8Array(await file.slice(0, n).arrayBuffer()),
    };
  }

  async function walkHandle(dir, prefix, out, onProgress) {
    for await (const handle of dir.values()) {
      if (out.length >= MAX_ITEMS) return;
      if (handle.name.startsWith('.') || handle.name === '$RECYCLE.BIN' || handle.name === 'node_modules') continue;
      const path = prefix + handle.name;
      if (handle.kind === 'directory') {
        try { await walkHandle(handle, path + '/', out, onProgress); } catch (e) { /* unreadable folder */ }
      } else if (Core.shelfFor(handle.name, path) || IMAGE.test(handle.name) || /\.(opf|nfo|xml)$/i.test(handle.name) || handle.name.toLowerCase() === 'metadata.db') {
        try { out.push(fileEntry(path, await handle.getFile())); } catch (e) { continue; }
        if (out.length % 200 === 0) onProgress('Found ' + out.length + ' files…');
      }
    }
  }

  async function serverEntries(onProgress) {
    const out = [];
    let health;
    try { health = await (await fetch('/api/health')).json(); } catch (e) { health = null; }
    if (!health) throw new Error('The FileCraft server is not running. Start it with "npm start" and open the page from it.');
    for (let offset = 0; offset < MAX_ITEMS;) {
      const res = await fetch('/api/search?sort=name&limit=100&offset=' + offset);
      if (!res.ok) throw new Error('The server search failed (' + res.status + ').');
      const data = await res.json();
      for (const r of data.rows) {
        const url = (window.FC_API || String)('/api/files/' + r.id + '/raw');
        out.push({
          path: (r.libraryName || 'server') + '/' + r.relPath, name: r.name, size: r.size, mtime: r.mtimeMs, url,
          blob: async () => { const x = await fetch(url); if (!x.ok) throw new Error('The server could not read this file.'); return x.blob(); },
          head: async (n) => new Uint8Array(await (await fetch(url + '?head=' + n)).arrayBuffer()),
        });
      }
      offset += data.rows.length;
      onProgress('Read ' + offset + ' of ' + data.total + ' catalog entries…');
      if (!data.rows.length || offset >= data.total) break;
    }
    return out;
  }

  const text = async (entry) => {
    const b = await entry.blob();
    return b.size > 40 * 1024 * 1024 ? '' : b.text();
  };

  /* RAR and 7-Zip are unpacked in memory, so very large comics are not looked inside. */
  const MAX_UNPACK = 300 * 1024 * 1024;

  /* A ZIP, or RAR/7-Zip whatever the extension says; null when it is too large to unpack. */
  async function openComic(blob) {
    const L = root.FileCraftLibArchive;
    if (!L || !L.kind(new Uint8Array(await blob.slice(0, 4).arrayBuffer()))) return root.FileCraftArchive.zip(blob);
    return blob.size > MAX_UNPACK ? null : L.open(blob);
  }

  async function innerComicInfo(entry) {
    // Do not fetch a whole large comic only to find it cannot be a ZIP.
    if (entry.size > MAX_UNPACK && root.FileCraftLibArchive && root.FileCraftLibArchive.kind(await entry.head(4))) return '';
    const arc = await openComic(await entry.blob());
    if (!arc) return '';
    try {
      const inner = arc.entries.find((x) => /(^|\/)comicinfo\.xml$/i.test(x.name));
      return inner ? new TextDecoder().decode(await arc.read(inner)) : '';
    } finally {
      if (arc.close) arc.close();
    }
  }

  /* ---------- scan: entries -> library items, reading other apps' metadata ---------- */
  /* `forced` is a shelf the user picked for everything in this batch that can go on it. */
  async function buildItems(sourceId, entries, onProgress, forced) {
    const byDir = new Map();
    for (const e of entries) {
      const d = dirOf(e.path);
      if (!byDir.has(d)) byDir.set(d, new Map());
      byDir.get(d).set(e.name.toLowerCase(), e);
    }
    // Calibre's database, if the chosen folder holds one: it is newer than the metadata.opf backups.
    const calibre = new Map();
    for (const e of entries) {
      if (e.name.toLowerCase() !== 'metadata.db' || !root.FileCraftSqlite || e.size > 256 * 1024 * 1024) continue;
      try {
        const db = root.FileCraftSqlite.open(new Uint8Array(await (await e.blob()).arrayBuffer()));
        for (const [folder, row] of Imports.calibre(db)) calibre.set((dirOf(e.path) + folder + '/').toLowerCase(), row);
      } catch (err) { /* not a Calibre library, or damaged: use the files themselves */ }
    }
    const calibreDirs = new Set();
    const items = [];
    const cache = new Map();
    const meta = async (entry, parse) => {
      if (!cache.has(entry)) {
        try { cache.set(entry, parse(await text(entry))); } catch (e) { cache.set(entry, {}); }
      }
      return cache.get(entry);
    };
    const media = entries.filter((e) => Core.shelfFor(e.name, e.path));
    let done = 0;
    for (const e of media) {
      if (++done % 50 === 0) onProgress('Reading details ' + done + ' of ' + media.length + '…');
      const dir = dirOf(e.path);
      const files = byDir.get(dir);
      const stem = Core.stem(e.name).toLowerCase();
      const rec = { id: sourceId + '\u0001' + e.path, source: sourceId, path: e.path, name: e.name, size: e.size, mtime: e.mtime, added: e.mtime, url: e.url };
      // A shelf the user chose wins over the guess, and survives rescans.
      const shelfKey = 'shelf|' + stateKey(rec);
      if (forced && Core.canShelve(e.name, forced)) await Store.put('state', shelfKey, forced);
      rec.shelf = await Store.get('state', shelfKey);
      const item = Core.makeItem(rec);
      const sidecar = ['-poster', '-cover', ''].map((s) => ['.jpg', '.jpeg', '.png', '.webp'].map((x) => files.get(stem + s + x)).find(Boolean)).find(Boolean)
        || ['cover.jpg', 'poster.jpg', 'folder.jpg', 'cover.png', 'poster.png', 'folder.png'].map((n) => files.get(n)).find(Boolean);
      if (sidecar) { item.coverPath = sidecar.path; if (sidecar.url) item.coverUrl = sidecar.url; }
      if (root.FileCraftArtModel) {
        const shared = item.shelf === 'music' || new Set(Array.from(files.values()).filter((f) => Core.shelfFor(f.name, f.path)).map((f) => Core.stem(f.name).toLowerCase())).size === 1;
        const found = root.FileCraftArtModel.sidecars(files, stem, shared);
        if (found.front) { item.coverPath = found.front.path; if (found.front.url) item.coverUrl = found.front.url; }
        for (const face of ['spine', 'back']) if (found[face]) item.art = Object.assign({}, item.art, { [face]: { path: found[face].path, url: found[face].url || '' } });
      }

      if (Core.AUDIO.test(e.name)) {
        if (root.FileCraftAlbums) {
          try {
            let tags = root.FileCraftAlbums.parseTags(await e.head(TAG_HEAD));
            if (!tags.title && !tags.album && e.size > TAG_HEAD && e.size < 30 * 1024 * 1024) tags = root.FileCraftAlbums.parseTags(await e.head(e.size));
            Core.applyMeta(item, { title: tags.title, artist: tags.artist, albumArtist: tags.albumArtist, album: tags.album, year: tags.year, index: parseInt(tags.track, 10) || null, disc: parseInt(tags.disc, 10) || null });
          } catch (err) { /* keep the file name */ }
        }
        if (!item.album) item.album = e.path.split('/').slice(-2, -1)[0] || '';
        if (item.shelf !== 'music' && !item.series) item.series = item.album; // audiobooks group by album
      } else if (item.shelf === 'video') {
        const videos = Array.from(files.keys()).filter((n) => Core.VIDEO.test(n)).length;
        const nfo = files.get(stem + '.nfo') || (videos === 1 ? files.get('movie.nfo') : null);
        if (nfo) Core.applyMeta(item, await meta(nfo, Imports.nfo));
        const parent = byDir.get(dirOf(dir.slice(0, -1)));
        const show = files.get('tvshow.nfo') || (parent && parent.get('tvshow.nfo'));
        if (show && item.season != null) Core.applyMeta(item, { series: (await meta(show, Imports.nfo)).title || '' });
      } else {
        const opf = files.get('metadata.opf');
        if (item.ext === 'fb2') {
          try {
            const bytes = await e.head(64 * 1024);
            const declared = /encoding=["']([\w-]+)["']/.exec(new TextDecoder().decode(bytes.subarray(0, 200)));
            Core.applyMeta(item, Imports.fb2(new TextDecoder(declared ? declared[1] : 'utf-8').decode(bytes)));
          } catch (err) { /* unknown encoding: keep the file name */ }
        }
        if (opf) { calibreDirs.add(dir.slice(0, -1)); Core.applyMeta(item, await meta(opf, Imports.opf)); }
        const row = calibre.get(dir.toLowerCase());
        if (row) {
          calibreDirs.add(dir.slice(0, -1));
          Core.applyMeta(item, row);
          // A series removed in Calibre can linger in metadata.opf, so the database wins even when empty.
          item.series = row.series;
          item.index = row.index;
        }
        const info = files.get('comicinfo.xml');
        if (info && item.shelf === 'comics') {
          const m = await meta(info, Imports.comicInfo);
          Core.applyMeta(item, { series: m.series, author: m.author, rtl: m.rtl });
        }
        if (['cbz', 'cbr', 'cb7'].includes(item.ext) && root.FileCraftArchive) {
          try {
            const xml = await innerComicInfo(e);
            if (xml) Core.applyMeta(item, Imports.comicInfo(xml));
          } catch (err) { /* damaged archive: list it by name */ }
        }
      }
      items.push(item);
    }

    for (const e of entries) {
      if (!ITUNES.test(e.name)) continue;
      try {
        const xml = await text(e);
        if (xml.indexOf('<plist') !== -1) applyItunes(items, xml);
      } catch (err) { /* not an iTunes library */ }
    }
    return Core.mergeFormats(items, calibreDirs);
  }

  function applyItunes(items, xml) {
    const matched = Imports.matchByPath(items.filter((i) => i.shelf === 'music'), Imports.itunes(xml));
    for (const item of items) {
      const r = matched.get(item.id);
      if (r) Core.applyMeta(item, { title: r.title, artist: r.artist, albumArtist: r.albumArtist, album: r.album, index: r.index, disc: r.disc, year: r.year });
    }
    return matched.size;
  }

  async function replaceItems(source, items) {
    const old = (await Store.all('items')).filter((i) => i.source === source.id);
    const keep = new Map(items.map((i) => [i.id, i]));
    for (const o of old) {
      const next = keep.get(o.id);
      if (next) next.added = o.added;
      if (next && o.hash && next.size === o.size && next.mtime === o.mtime) next.hash = o.hash;
      if (!next || next.size !== o.size || next.mtime !== o.mtime || next.coverPath !== o.coverPath) await Store.del('covers', o.id);
      if (!next) await Store.del('items', o.id);
    }
    await Store.putItems(items);
    source.count = items.length;
    source.scannedAt = Date.now();
    await Store.put('sources', source.id, source);
  }

  /* ---------- adding and rescanning ---------- */
  const canPickFolders = () => typeof root.showDirectoryPicker === 'function';

  async function scanHandle(source, handle, onProgress, forced) {
    const entries = [];
    await walkHandle(handle, handle.name + '/', entries, onProgress);
    await replaceItems(source, await buildItems(source.id, entries, onProgress, forced));
    return source;
  }

  async function addFolder(onProgress) {
    return addHandle(await root.showDirectoryPicker({ mode: 'read' }), onProgress);
  }

  /* A folder handle, from the picker or from a drop. */
  async function addHandle(handle, onProgress, forced) {
    const sources = await Store.all('sources');
    let source = null;
    for (const s of sources) {
      if (s.type === 'folder' && s.handle && s.handle.isSameEntry && await s.handle.isSameEntry(handle)) source = s;
    }
    source = source || { id: newId(), type: 'folder', name: handle.name, handle };
    sessionHandles.set(source.id, handle);
    return scanHandle(source, handle, onProgress, forced);
  }

  /* Fallback where folders cannot be remembered: the browser hands over File objects. */
  async function addFiles(fileList, onProgress, forced) {
    const files = Array.from(fileList);
    if (!files.length) return null;
    const first = files[0].webkitRelativePath || '';
    const name = first ? first.split('/')[0] : files.length + ' chosen files';
    const sources = await Store.all('sources');
    const source = sources.find((s) => s.type === 'files' && first && s.name === name) || { id: newId(), type: 'files', name };
    const entries = files.map((f) => fileEntry(f.webkitRelativePath || f.name, f));
    memoryFiles.set(source.id, new Map(files.map((f) => [f.webkitRelativePath || f.name, f])));
    await replaceItems(source, await buildItems(source.id, entries, onProgress, forced));
    return source;
  }

  /* ---------- duplicates: a hash of the whole content, read a piece at a time ---------- */
  const PIECE = 8 * 1024 * 1024;
  const KEEP_COPY = 500 * 1024 * 1024;

  async function contentHash(blob) {
    const H = root.FileCraftHash;
    const subtle = root.crypto && root.crypto.subtle; // missing on plain http pages
    const parts = [];
    for (let at = 0; at < blob.size; at += PIECE) {
      const bytes = new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer());
      parts.push(subtle ? await H.sha256Hex(bytes) : H.md5Hex(bytes));
    }
    if (parts.length === 1) return parts[0];
    const joined = new TextEncoder().encode(parts.join(''));
    return subtle ? H.sha256Hex(joined) : H.md5Hex(joined);
  }

  /* Only files of the same size can be identical, so only those are read. */
  async function markDuplicates(onProgress) {
    const local = new Set((await Store.all('sources')).filter((s) => s.type === 'folder' || s.type === 'files' || s.type === 'picked' || isLinked(s)).map((s) => s.id));
    const bySize = new Map();
    for (const i of await Store.all('items')) {
      if (!i.size || !local.has(i.source)) continue;
      if (!bySize.has(i.size)) bySize.set(i.size, []);
      bySize.get(i.size).push(i);
    }
    const todo = [].concat(...Array.from(bySize.values()).filter((g) => g.length > 1)).filter((i) => !i.hash);
    let done = 0;
    for (const item of todo) {
      onProgress('Checking for duplicates ' + (++done) + ' of ' + todo.length + '…');
      try { item.hash = await contentHash(await blobFor(item, false)); } catch (e) { continue; }
      await Store.putItems([item]);
    }
  }

  /* ---------- single files, dropped or sent over from the inspector ---------- */
  const PICKED = { id: 'picked', type: 'picked', name: 'Added by hand' };

  /* picks: [{ file, handle? }]. A file already in the library is not added twice.
     Without a file handle a copy is kept in the browser, so it still opens later. */
  async function addPicked(picks, onProgress, forced) {
    const source = (await Store.get('sources', PICKED.id)) || Object.assign({ handles: {} }, PICKED);
    const all = await Store.all('items');
    const result = { added: 0, duplicates: 0, skipped: 0, session: 0 };
    const session = memoryFiles.get(PICKED.id) || new Map();
    /* Copies kept in the browser have a budget: dragging a whole collection in (plain http has no file handles)
       must not fill the browser's storage and crash the tab. Past it, files are followed for this visit only. */
    let copyRoom = 256 * 1024 * 1024;
    try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); copyRoom = Math.min(copyRoom, ((e.quota || 0) - (e.usage || 0)) * 0.5); } } catch (e) { /* keep the budget */ }
    memoryFiles.set(PICKED.id, session);
    for (const { file, handle } of picks) {
      if (!(forced && Core.canShelve(file.name, forced)) && !Core.shelfFor(file.name, file.name)) { result.skipped++; continue; }
      onProgress('Adding ' + file.name + '…');
      const hash = await contentHash(file);
      let same = null;
      for (const other of all) {
        if (other.size !== file.size) continue;
        if (!other.hash) {
          try { other.hash = await contentHash(await blobFor(other, false)); await Store.putItems([other]); } catch (e) { continue; }
        }
        if (other.hash === hash) { same = other; break; }
      }
      if (same) {
        result.duplicates++;
        // Choosing a shelf for a file that is already here moves it.
        if (forced && same.shelf !== forced && Core.canShelve(same.name, forced)) Object.assign(same, await setShelf(same, forced));
        continue;
      }
      let path = PICKED.name + '/' + file.name;
      for (let n = 2; all.some((i) => i.source === PICKED.id && i.path === path); n++) path = PICKED.name + '/' + n + '/' + file.name;
      session.set(path, file);
      const [item] = await buildItems(PICKED.id, [fileEntry(path, file)], onProgress, forced);
      item.added = Date.now();
      item.hash = hash;
      if (handle) source.handles[path] = handle;
      else {
        try {
          if (file.size > KEEP_COPY || file.size > copyRoom) throw new Error('too large to copy');
          await Store.put('covers', 'file\u0001' + item.id, file);
          copyRoom -= file.size;
        } catch (e) { result.session++; }
      }
      await Store.putItems([item]);
      all.push(item);
      result.added++;
    }
    source.count = all.filter((i) => i.source === PICKED.id).length;
    if (source.count) await Store.put('sources', PICKED.id, source);
    return result;
  }

  /* Files like `like` under a folder the user picked. */
  async function findSimilar(dir, like, onProgress, depth) {
    const out = [];
    for await (const handle of dir.values()) {
      if (out.length >= 2000) break;
      if (handle.name.startsWith('.') || handle.name === '$RECYCLE.BIN' || handle.name === 'node_modules') continue;
      try {
        if (handle.kind === 'directory') { if ((depth || 0) < 6) out.push(...await findSimilar(handle, like, onProgress, (depth || 0) + 1)); }
        else if (Core.similar(handle.name, like)) {
          out.push({ file: await handle.getFile(), handle });
          if (out.length % 100 === 0) onProgress('Found ' + out.length + ' similar files…');
        }
      } catch (e) { /* unreadable: leave it out */ }
    }
    return out;
  }

  async function setShelf(item, shelf) {
    await Store.put('state', 'shelf|' + stateKey(item), shelf);
    const next = Core.reshelve(item, shelf);
    await Store.putItems([next]);
    await Store.del('covers', next.id);
    return next;
  }

  async function addServer(onProgress) {
    const entries = await serverEntries(onProgress);
    const sources = await Store.all('sources');
    const source = sources.find((s) => s.type === 'server') || { id: 'server', type: 'server', name: 'This FileCraft server' };
    await replaceItems(source, await buildItems(source.id, entries, onProgress));
    return source;
  }

  /* ---------- what FileCraft already has: case files and the File library ---------- */
  const isLinked = (source) => source.type === 'cases' || source.type === 'filedb';
  /* Loose text files are mostly not reading matter; they can still be added by hand. */
  const wanted = (name, path) => !/\.(txt|md|html?|xhtml)$/i.test(name) && (Core.shelfFor(name, path) || IMAGE.test(name) || /\.(opf|nfo|xml)$/i.test(name) || name.toLowerCase() === 'metadata.db');
  const libraryReaders = new Map(); // sourceId -> open(fileId, ask)

  async function caseFiles() {
    if (!root.FileCraftCases) return null;
    const cases = await Promise.race([root.FileCraftCases(), new Promise((resolve) => setTimeout(resolve, 15000, null))]);
    if (!cases) return null;
    const files = new Map();
    const add = (path, file) => {
      if (files.size >= MAX_ITEMS || !(file instanceof Blob) || !wanted(file.name, path)) return;
      let unique = path;
      for (let n = 2; files.has(unique); n++) unique = path.replace('/', '/' + n + '/');
      files.set(unique, file);
    };
    const walk = async (node, prefix) => {
      if (files.size >= MAX_ITEMS) return;
      try { await cases.load(node); } catch (e) { return; }
      for (const f of node.files || []) if (f.file) add(prefix + f.name, f.file);
      for (const d of node.dirs || []) await walk(d, prefix + d.name + '/');
    };
    for (const entry of cases.entries) {
      if (!entry || entry.hidden) continue;
      if (entry.type === 'folder') await walk(entry.node, 'Case files/' + entry.name + '/');
      else add('Case files/' + entry.name, entry.file);
    }
    return files;
  }

  /* Bring one linked source up to date. Details are read again only when its file list changed. */
  async function follow(source, entries, onProgress, force) {
    const old = await Store.get('sources', source.id);
    if (!entries.length) {
      if (old) await forget(source.id);
      return !!old;
    }
    const list = new TextEncoder().encode(Core.RULES + '\n' + entries.map((e) => e.path + '|' + e.size + '|' + e.mtime).sort().join('\n'));
    const signature = root.FileCraftHash.md5Hex(list);
    const next = Object.assign({}, old, source, { signature });
    await Store.put('sources', next.id, next); // opening a file needs the source record
    if (old && old.signature === signature && !force) return false;
    const items = await buildItems(next.id, entries, onProgress);
    const hashes = new Map(entries.filter((e) => e.hash).map((e) => [e.path, e.hash]));
    for (const item of items) {
      item.linked = true;
      if (hashes.has(item.path)) item.hash = hashes.get(item.path);
    }
    await replaceItems(next, items);
    return true;
  }

  /* Read-only, and nothing is asked for: a folder still needing permission is read on click.
     Returns true when the library changed. */
  async function syncFileCraft(onProgress, force) {
    let changed = false;

    const files = await caseFiles();
    if (files) {
      memoryFiles.set('fc-cases', files);
      const entries = Array.from(files, ([path, file]) => fileEntry(path, file));
      if (await follow({ id: 'fc-cases', type: 'cases', name: 'Case files' }, entries, onProgress, force)) changed = true;
    }

    const browser = root.FileCraftBrowser;
    if (browser && browser.libraryFiles) {
      const { databases } = await browser.api('/api/databases');
      const present = new Set();
      for (const db of databases) {
        const id = 'fc-db-' + db.slug;
        present.add(id);
        const library = await browser.libraryFiles(db.slug);
        libraryReaders.set(id, library.open);
        const ids = {};
        const entries = [];
        for (const f of library.files) {
          if (!wanted(f.name, f.path) || entries.length >= MAX_ITEMS) continue;
          let path = f.path;
          for (let n = 2; ids[path] != null; n++) path = f.path.replace('/', '/' + n + '/');
          ids[path] = f.id;
          const blob = () => library.open(f.id, false);
          entries.push({
            path, name: f.name, size: f.size, mtime: f.mtime, blob,
            head: async (n) => new Uint8Array(await (await blob()).slice(0, n).arrayBuffer()),
            // The catalog hashes small files the same way contentHash does.
            hash: f.size <= PIECE && root.crypto && root.crypto.subtle ? f.sha256 : '',
          });
        }
        if (await follow({ id, type: 'filedb', name: 'File library: ' + db.name, slug: db.slug, temp: !!db.temp, ids }, entries, onProgress, force)) changed = true;
      }
      for (const s of await Store.all('sources')) {
        if (s.type === 'filedb' && !present.has(s.id)) { await forget(s.id); changed = true; }
      }
    }

    /* The local server's catalog, only for people who use the File library that way. */
    let usesServer = false;
    try { usesServer = root.localStorage.getItem('fc-lib-mode') === 'server'; } catch (e) { /* storage blocked */ }
    if (usesServer) {
      try {
        const entries = await serverEntries(onProgress);
        if (await follow({ id: 'server', type: 'server', name: 'This FileCraft server' }, entries, onProgress, force)) changed = true;
      } catch (e) { /* server not running: keep what is there */ }
    }
    return changed;
  }

  async function forget(id) {
    memoryFiles.delete(id);
    sessionHandles.delete(id);
    libraryReaders.delete(id);
    if (id === PICKED.id) for (const i of await Store.all('items')) if (i.source === id) await Store.del('covers', 'file\u0001' + i.id);
    return Store.removeSource(id);
  }

  /* ---------- other library servers (only ever the address the user typed) ---------- */
  function authHeaders(config, url) {
    const h = {};
    /* Credentials go to the configured origin only, never to a link found in a feed. */
    try { if (new URL(url).origin !== new URL(config.url).origin) return h; } catch (e) { return h; }
    if (config.type === 'opds' && config.username) {
      const bytes = new TextEncoder().encode(config.username + ':' + (config.password || ''));
      h.Authorization = 'Basic ' + btoa(String.fromCharCode(...bytes));
    }
    if (config.type === 'audiobookshelf') h.Authorization = 'Bearer ' + config.token;
    if (config.type === 'jellyfin' || config.type === 'plex' || config.type === 'audiobookshelf') h.Accept = 'application/json';
    return h;
  }

  async function remoteFetch(config, url) {
    const headers = authHeaders(config, url);
    let res;
    if (config.viaProxy) {
      res = await fetch('/api/library-proxy', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FileCraft-Library': '1' }, body: JSON.stringify({ url, headers }) });
    } else {
      try { res = await fetch(url, { headers, credentials: 'omit', referrerPolicy: 'no-referrer' }); }
      catch (e) { throw new Error('The browser could not reach that server. If the address is right, open FileCraft from its local server and tick "Relay through this computer".'); }
    }
    if (!res.ok) throw new Error('The library server answered ' + res.status + (res.status === 401 ? ' (check the user name, password or key)' : '') + '.');
    return res;
  }

  async function remoteRecords(config, onProgress) {
    const base = config.url.replace(/\/+$/, '');
    const json = async (url) => (await remoteFetch(config, url)).json();
    if (config.type === 'opds') {
      const origin = new URL(config.url).origin;
      const queue = [config.url];
      const seen = new Set();
      const books = new Map();
      while (queue.length && seen.size < 300 && books.size < 10000) {
        const url = queue.shift();
        if (!url || seen.has(url) || new URL(url).origin !== origin) continue;
        seen.add(url);
        const page = Imports.opds(await (await remoteFetch(config, url)).text(), url);
        for (const b of page.books) books.set(b.remoteId, b);
        queue.push(page.next, ...page.folders.map((f) => f.url));
        onProgress('Read ' + books.size + ' books from ' + seen.size + ' catalog pages…');
      }
      return Array.from(books.values()).map((b) => Object.assign(b, { shelf: '' }));
    }
    if (config.type === 'jellyfin') {
      return Imports.jellyfin(await json(base + '/Items?Recursive=true&IncludeItemTypes=Movie,Episode,Audio,Book&Fields=Path&Limit=' + MAX_ITEMS + '&api_key=' + encodeURIComponent(config.token)), base, config.token);
    }
    if (config.type === 'plex') {
      const t = 'X-Plex-Token=' + encodeURIComponent(config.token);
      const sections = ((await json(base + '/library/sections?' + t)).MediaContainer || {}).Directory || [];
      const out = [];
      for (const s of sections) {
        const type = s.type === 'show' ? '&type=4' : s.type === 'artist' ? '&type=10' : s.type === 'movie' ? '' : null;
        if (type === null) continue;
        onProgress('Reading ' + s.title + '…');
        out.push(...Imports.plex(await json(base + '/library/sections/' + encodeURIComponent(s.key) + '/all?' + t + type), base, config.token));
      }
      return out;
    }
    if (config.type === 'audiobookshelf') {
      const out = [];
      const libs = (await json(base + '/api/libraries')).libraries || [];
      for (const lib of libs) {
        const list = (await json(base + '/api/libraries/' + encodeURIComponent(lib.id) + '/items?limit=0')).results || [];
        let n = 0;
        for (const x of list.slice(0, 3000)) {
          onProgress('Reading ' + lib.name + ' ' + (++n) + ' of ' + list.length + '…');
          out.push(...Imports.audiobookshelf({ results: [await json(base + '/api/items/' + encodeURIComponent(x.id) + '?expanded=1')] }, base, config.token));
        }
      }
      return out;
    }
    throw new Error('Unknown server type.');
  }

  async function addRemote(config, onProgress, existing) {
    const url = new URL(config.url);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('The address must start with http:// or https://.');
    const source = existing || { id: newId(), type: 'remote', name: config.name || config.type + ' · ' + url.host };
    source.config = config;
    const records = await remoteRecords(config, onProgress);
    const items = await Promise.all(records.slice(0, MAX_ITEMS).map(async (r) => {
      const name = (r.title || 'Untitled') + (r.ext ? '.' + r.ext : '');
      const item = Core.makeItem({ id: source.id + '\u0001' + r.remoteId, source: source.id, remoteId: r.remoteId, name, path: name, shelf: r.shelf || Core.shelfFor(name, name) || 'books', added: Date.now() });
      const known = Object.assign({}, r);
      delete known.shelf;
      Core.applyMeta(item, known);
      const moved = await Store.get('state', 'shelf|' + stateKey(item));
      if (moved) item.shelf = moved;
      return item;
    }));
    await replaceItems(source, items);
    return source;
  }

  /* Rescan one source. Returns false when the user has to choose the files again. */
  async function rescan(source, onProgress) {
    if (isLinked(source)) { await syncFileCraft(onProgress, true); return true; }
    if (source.type === 'server') { await addServer(onProgress); return true; }
    if (source.type === 'remote') { await addRemote(source.config, onProgress, source); return true; }
    if (source.type === 'folder') {
      const handle = await folderHandle(source, true);
      await scanHandle(source, handle, onProgress);
      return true;
    }
    return false;
  }

  /* ---------- opening a scanned file again ---------- */
  async function folderHandle(source, ask) {
    const handle = sessionHandles.get(source.id) || source.handle;
    if (!handle) throw new Error('Add the folder "' + source.name + '" again.');
    if (handle.queryPermission && (await handle.queryPermission({ mode: 'read' })) !== 'granted') {
      if (!ask || (await handle.requestPermission({ mode: 'read' })) !== 'granted') throw new Error('FileCraft needs your permission to read "' + source.name + '" again.');
    }
    return handle;
  }

  /* The bytes of a file in a local source. `ask` is true after a click, so the
     browser may show its permission prompt. */
  async function localFile(source, path, ask) {
    if (source.type === 'filedb') {
      let open = libraryReaders.get(source.id);
      if (!open) libraryReaders.set(source.id, open = (await root.FileCraftBrowser.libraryFiles(source.slug)).open);
      return open(source.ids[path], ask);
    }
    if (source.type === 'cases') {
      const f = memoryFiles.get(source.id) && memoryFiles.get(source.id).get(path);
      if (!f) throw new Error('Open this file in FileCraft again: it was too large to keep.');
      return f;
    }
    if (source.type === 'files') {
      const f = memoryFiles.get(source.id) && memoryFiles.get(source.id).get(path);
      if (!f) throw new Error('Choose "' + source.name + '" again (Sources → Choose again). This browser cannot keep access after a reload.');
      return f;
    }
    if (source.type === 'picked') {
      const held = memoryFiles.get(source.id) && memoryFiles.get(source.id).get(path);
      if (held) return held;
      const handle = source.handles && source.handles[path];
      if (handle) {
        if (handle.queryPermission && (await handle.queryPermission({ mode: 'read' })) !== 'granted') {
          if (!ask || (await handle.requestPermission({ mode: 'read' })) !== 'granted') throw new Error('FileCraft needs your permission to read "' + handle.name + '" again.');
        }
        return handle.getFile();
      }
      const copy = await Store.get('covers', 'file\u0001' + source.id + '\u0001' + path);
      if (!copy) throw new Error('Add this file again: the browser could not keep it.');
      return copy;
    }
    let dir = await folderHandle(source, ask);
    const parts = path.split('/').slice(1);
    const name = parts.pop();
    for (const p of parts) dir = await dir.getDirectoryHandle(p);
    return (await dir.getFileHandle(name)).getFile();
  }

  async function blobFor(item, ask) {
    const source = await Store.get('sources', item.source);
    if (!source) throw new Error('This source was removed.');
    if (source.type === 'folder' || source.type === 'files' || source.type === 'picked' || isLinked(source)) return localFile(source, item.path, ask);
    const res = source.type === 'remote' ? await remoteFetch(source.config, item.url) : await fetch(item.url);
    if (!res.ok) throw new Error('The server could not read this file.');
    return res.blob();
  }

  /* A URL a media element can play. Call revoke() when finished. */
  async function mediaUrl(item) {
    const source = await Store.get('sources', item.source);
    const direct = source && (source.type === 'server' || (source.type === 'remote' && !Object.keys(authHeaders(source.config, item.url)).some((k) => k === 'Authorization') && !source.config.viaProxy));
    if (direct) return { url: item.url, revoke() {} };
    const url = URL.createObjectURL(await blobFor(item, true));
    return { url, revoke: () => URL.revokeObjectURL(url) };
  }

  /* ---------- covers ---------- */
  async function shrink(blob) {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, 320 / bmp.width);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.82));
  }

  async function embeddedCover(item) {
    if (Core.AUDIO.test(item.name)) {
      if (!root.FileCraftTagWrite) return null;
      const file = await blobFor(item, false);
      if (file.size > 60 * 1024 * 1024) return null;
      const r = root.FileCraftTagWrite.readCover(new Uint8Array(await file.arrayBuffer()));
      return r && r.cover ? new Blob([r.cover.bytes], { type: r.cover.mime }) : null;
    }
    const A = root.FileCraftArchive;
    if (['cbz', 'cbr', 'cb7', 'epub'].includes(item.ext)) {
      // Too large to unpack: do not download it from a server just to find that out.
      if ((item.ext === 'cbr' || item.ext === 'cb7') && item.size > MAX_UNPACK) return null;
      const file = await blobFor(item, false);
      const arc = item.ext === 'epub' ? await A.zip(file) : await openComic(file);
      if (!arc) return null;
      try {
        const images = arc.entries.filter((e) => IMAGE.test(e.name) && !e.name.startsWith('__MACOSX')).sort((a, b) => Core.cmp(a.name, b.name));
        let pick = images[0];
        if (item.ext === 'epub') pick = images.find((e) => /cover/i.test(e.name)) || images[0];
        return pick ? new Blob([await arc.read(pick)]) : null;
      } finally {
        if (arc.close) arc.close();
      }
    }
    if (item.ext === 'mobi' || item.ext === 'azw' || item.ext === 'azw3') {
      const file = await blobFor(item, false);
      let failed = null;
      if (root.FileCraftKindle) {
        try {
          const found = await root.FileCraftKindle.cover(file);
          if (found) return found;
        } catch (e) { failed = e; }
      }
      // Older books may name no cover: take the first picture, as the simple parser finds it.
      try {
        const book = await A.mobi(file);
        return book.images[0] ? new Blob([book.images[0]]) : null;
      } catch (e) {
        if (!e.needsKindle) throw e;
        if (failed) throw failed;
        return null;
      }
    }
    if (item.ext === 'fb2') {
      const file = await blobFor(item, false);
      const xml = await file.text();
      const ref = /<coverpage>[\s\S]*?href="#([^"]+)"/.exec(xml);
      if (!ref) return null;
      const bin = new RegExp('<binary[^>]*id="' + ref[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*>([^<]+)</binary>').exec(xml);
      return bin ? new Blob([Uint8Array.from(atob(bin[1].replace(/\s+/g, '')), (c) => c.charCodeAt(0))]) : null;
    }
    if ((item.ext === 'djvu' || item.ext === 'djv') && root.FileCraftDjvu) {
      const file = await blobFor(item, false);
      if (file.size > 80 * 1024 * 1024) return null;
      const doc = await root.FileCraftDjvu.open(file);
      try {
        const { canvas } = await doc.render(0, { width: 320, height: 0, thumb: true });
        return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
      } finally { doc.close(); }
    }
    if (item.ext === 'pdf' && root.pdfjsLib) {
      const file = await blobFor(item, false);
      if (file.size > 80 * 1024 * 1024) return null;
      root.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('js/vendor/pdf.worker.min.js?v=1', location.href).href;
      const doc = await root.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
      try {
        const page = await doc.getPage(1);
        const vp = page.getViewport({ scale: 320 / page.getViewport({ scale: 1 }).width });
        const c = document.createElement('canvas');
        c.width = vp.width; c.height = vp.height;
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        return await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.82));
      } finally { doc.destroy(); }
    }
    return null;
  }

  /* Spine or back art found beside the file, or inside an EPUB/comic archive. Never prompts for permission. */
  async function artFile(item, face) {
    const source = await Store.get('sources', item.source);
    if (!source) return null;
    const side = item.art && item.art[face];
    if (side) {
      if (!side.url) return localFile(source, side.path, false);
      return (source.type === 'remote' ? await remoteFetch(source.config, side.url) : await fetch(side.url)).blob();
    }
    if ((item.ext === 'cbz' || item.ext === 'epub') && (source.type === 'folder' || source.type === 'files' || isLinked(source))) {
      const zip = await root.FileCraftArchive.zip(await blobFor(item, false));
      const named = new RegExp('(^|[/_. -])' + (face === 'back' ? 'back([_ -]?cover)?' : 'spine') + '\\.(jpe?g|png|webp|gif)$', 'i');
      const hit = zip.entries.find((e) => named.test(e.name) && !e.name.startsWith('__MACOSX'));
      if (hit) return new Blob([await zip.read(hit)]);
    }
    return null;
  }

  /* Unpacking for a cover can hold hundreds of megabytes, so these take turns. */
  let unpacking = Promise.resolve();
  function inTurn(job) {
    const run = unpacking.then(job);
    unpacking = run.catch(() => {});
    return run;
  }

  /* Cached thumbnail, or null. Never prompts for permission. A front the person chose wins,
     and a book's "cover" that is only a page of text is passed over. */
  async function coverFor(item) {
    const own = await Store.get('covers', 'art\u0001' + stateKey(item) + '\u0001front');
    if (own) return own.blob;
    const blob = await fileCover(item);
    if (blob && root.FileCraftArt && await root.FileCraftArt.isTextPage(item, blob)) return null;
    return blob;
  }

  /* What is cached for the file itself: a picture, false or 0 for none, undefined when not read yet. */
  const cachedCover = (item) => Store.get('covers', item.id);

  async function fileCover(item) {
    const cached = await Store.get('covers', item.id);
    // Earlier versions cached some formats as coverless (false), so those store 0 instead.
    const packed = ['cbr', 'cb7', 'mobi', 'azw', 'azw3', 'djvu', 'djv'].includes(item.ext);
    if (cached !== undefined && !(packed && cached === false)) return cached || null;
    let blob = null;
    try {
      const source = await Store.get('sources', item.source);
      if (item.coverUrl) blob = await (source.type === 'remote' ? await remoteFetch(source.config, item.coverUrl) : await fetch(item.coverUrl)).blob();
      else if (item.coverPath) blob = await localFile(source, item.coverPath, false);
      else if (source.type === 'folder' || source.type === 'files' || source.type === 'picked' || isLinked(source)) blob = await (packed || item.ext === 'cbz' ? inTurn(() => embeddedCover(item)) : embeddedCover(item));
      if (blob) blob = await shrink(blob);
    } catch (e) {
      if (/permission|again/i.test(e.message)) return null; // try again once access returns
      // The unpackers can fail for passing reasons (a module or worker that did not load), so do not remember that.
      if (packed && e.name !== 'DrmError') return null;
      blob = null;
    }
    await Store.put('covers', item.id, blob || (packed ? 0 : false));
    return blob;
  }

  root.FileCraftLibSources = {
    canPickFolders, addFolder, addFiles, addServer, addRemote, rescan, applyItunes, buildItems,
    blobFor, mediaUrl, coverFor, cachedCover, artFile, stateKey,
    addHandle, addPicked, findSimilar, setShelf, markDuplicates,
    syncFileCraft, isLinked, forget,
  };
})(window);
