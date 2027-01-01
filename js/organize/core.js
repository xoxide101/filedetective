/* Music folder organizer: pure planning logic. It reads nothing and writes nothing by itself. */
(function (root) {
  'use strict';
  const inNode = typeof module !== 'undefined' && module.exports;
  const Tw = root.FileCraftTagWrite || (inNode ? require('../tagwrite.js') : null);
  const Albums = root.FileCraftAlbums || (inNode ? require('../albums.js') : null);

  const AUDIO = /\.(mp3|flac|m4a|m4b|aac|ogg|oga|opus|wav|wma|aiff?|alac|ape|wv|mpc|dsf|dff|tak|tta|shn)$/i;
  const TRACK = '%multidisc%$num(%track%,2) - %title%';
  const MIXED_TRACK = '%multidisc%$num(%track%,2) - %artist% - %title%';
  const ALBUM = '(%year%) %album%';
  const NAMED = '/' + ALBUM + '/' + TRACK;
  /* levels = what each folder level below the category folder means, used when tags are missing. */
  const CATEGORIES = [
    { id: 'discographies', group: 'audio', folder: 'Discographies', suffix: 'Discography', levels: ['artist', 'release'], mask: '%artist% (%years%) - %suffix%' + NAMED },
    { id: 'albums', group: 'audio', folder: 'Albums', suffix: 'Albums', levels: ['artist', 'release'], mask: '%artist% - %suffix%' + NAMED },
    { id: 'compilations', group: 'audio', folder: 'Compilations', suffix: 'Compilations', levels: ['release'], mask: ALBUM + ' - %suffix%/' + MIXED_TRACK },
    { id: 'soundtracks', group: 'audio', folder: 'Soundtracks', suffix: 'Soundtracks', levels: ['release'], mask: ALBUM + ' - %suffix%/' + TRACK },
    { id: 'various', group: 'audio', folder: 'Various Artists', suffix: 'Various Artists', levels: ['release'], mask: ALBUM + ' - %suffix%/' + MIXED_TRACK },
    { id: 'labels', group: 'audio', folder: 'Music Labels', aliases: ['Record Labels'], suffix: 'Music Labels', levels: ['label', 'artist', 'release'], mask: '%label% - %suffix%/%artist%' + NAMED },
    { id: 'live', group: 'other', folder: 'Live Recordings', suffix: 'Live Recordings', levels: ['artist', 'release'], mask: '%artist% - %suffix%' + NAMED },
    { id: 'demos', group: 'other', folder: 'Demos', suffix: 'Demos', levels: ['artist', 'release'], mask: '%artist% - %suffix%' + NAMED },
    { id: 'bootlegs', group: 'other', folder: 'Bootlegs', suffix: 'Bootlegs', levels: ['artist', 'release'], mask: '%artist% - %suffix%' + NAMED },
    { id: 'radio', group: 'other', folder: 'Radio Shows', suffix: 'Radio Shows', levels: ['release'], mask: ALBUM + ' - %suffix%/' + TRACK },
    { id: 'unsorted', group: 'other', folder: 'Unsorted', suffix: '', levels: [], mask: '' },
  ];
  /* What the user can declare a picked folder to be. strip = name levels the picked folder already stands for. */
  const FOLDER_TYPES = [
    { id: 'mixed', label: 'Mixed or unsorted music (guess each release)' },
    { id: 'root', label: 'Whole music folder (Lossless, Lossy, Other inside)' },
    { id: 'discographies', label: 'Discography collection (one folder per artist)', category: 'discographies' },
    { id: 'artist', label: 'One artist\u2019s discography', category: 'discographies', strip: 1 },
    { id: 'labels', label: 'Music labels (one folder per label)', category: 'labels' },
    { id: 'label', label: 'One music label', category: 'labels', strip: 1 },
    { id: 'release', label: 'One album or release', strip: 2 },
  ].concat(CATEGORIES.filter((c) => ['discographies', 'labels', 'unsorted'].indexOf(c.id) < 0).map((c) => ({ id: c.id, label: c.folder, category: c.id })));
  const ROLES = ['artist', 'label', 'release', 'skip'];

  const byId = (list, id) => list.find((x) => x.id === id) || null;
  const plain = (s) => String(s == null ? '' : s).replace(/[%$]/g, '').replace(/[\\/]/g, '-').trim();
  const lower = (s) => String(s || '').toLowerCase();
  const join = (...parts) => parts.filter(Boolean).join('/');
  const dirOf = (p) => (p.lastIndexOf('/') >= 0 ? p.slice(0, p.lastIndexOf('/')) : '');
  const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1);
  const YEARS_MARK = '\u00a7years\u00a7';
  const YEARS = /\(\s*(?:\u00a7years\u00a7|(?:19|20)\d\d(?:\s*[-\u2013]\s*(?:19|20)\d\d)?)?\s*\)|\u00a7years\u00a7/g;
  const yearKey = (s) => lower(s).replace(YEARS, ' ').replace(/\s+/g, ' ').trim();
  const isMoving = (r) => r.status === 'move' || (r.status === 'unsure' && r.to !== r.from);

  function defaultConfig() {
    const categories = {};
    for (const c of CATEGORIES) categories[c.id] = { folder: c.folder, suffix: c.suffix, mask: c.mask };
    return { lossless: 'Lossless', lossy: 'Lossy', other: 'Other', categories };
  }
  /* Saved or imported settings: keep only known text fields, fill the rest from the defaults. */
  function cleanConfig(input) {
    const out = defaultConfig();
    const src = input && typeof input === 'object' ? input : {};
    const name = (v, d) => { const s = plain(v).replace(/[:*?"<>|\u0000-\u001f]/g, '-').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80); return s || d; };
    for (const k of ['lossless', 'lossy', 'other']) out[k] = name(src[k], out[k]);
    for (const c of CATEGORIES) {
      const s = src.categories && src.categories[c.id];
      if (!s || typeof s !== 'object') continue;
      const t = out.categories[c.id];
      t.folder = name(s.folder, t.folder);
      if (typeof s.suffix === 'string') t.suffix = plain(s.suffix).slice(0, 80);
      if (c.id !== 'unsorted' && typeof s.mask === 'string' && s.mask.trim()) t.mask = s.mask.trim().slice(0, 400);
    }
    return out;
  }
  const categoryDir = (cfg, cat, lossless) => {
    const c = byId(CATEGORIES, cat);
    return join(c.group === 'other' ? cfg.other : lossless ? cfg.lossless : cfg.lossy, cfg.categories[cat].folder);
  };
  /* Every folder of the layout, for "Create folders". */
  function skeleton(config) {
    const cfg = cleanConfig(config), out = [];
    for (const c of CATEGORIES) {
      if (c.group === 'other') out.push(categoryDir(cfg, c.id));
      else out.push(categoryDir(cfg, c.id, true), categoryDir(cfg, c.id, false));
    }
    return out;
  }

  /* Real codec: M4A/MP4 can hold ALAC (lossless) or AAC (lossy), so look inside the sample description. */
  async function isLossless(file, name) {
    const ext = (/\.([^.]+)$/.exec(name || (file && file.name) || '') || [])[1];
    if (!/^(m4a|m4b|mp4)$/i.test(ext || '')) return Tw.qualityOf(ext) === 'Lossless';
    const path = ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd'];
    let pos = 0, end = file.size, depth = 0, guard = 0;
    while (pos + 8 <= end && guard++ < 500) {
      const h = new DataView(await file.slice(pos, pos + 16).arrayBuffer());
      let size = h.getUint32(0), head = 8;
      const type = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7));
      if (size === 1 && h.byteLength >= 16) { size = h.getUint32(8) * 4294967296 + h.getUint32(12); head = 16; }
      else if (size === 0) size = end - pos;
      if (size < head) break;
      if (type === path[depth]) {
        if (type === 'stsd') {
          const b = new Uint8Array(await file.slice(pos + head + 12, pos + head + 16).arrayBuffer());
          return String.fromCharCode(...b) === 'alac';
        }
        end = pos + size; pos += head; depth++;
      } else pos += size;
    }
    return false;
  }

  /* Hints from a folder name by its role, for files whose tags are missing. */
  function folderHints(name, role, cfg) {
    let s = String(name || '');
    for (const c of CATEGORIES) {
      const suf = cfg.categories[c.id].suffix;
      if (suf && lower(s).endsWith(' - ' + lower(suf))) { s = s.slice(0, -(suf.length + 3)); break; }
    }
    if (role === 'artist' || role === 'label') return { [role]: s.replace(YEARS, '').trim() };
    if (role !== 'release') return {};
    const m = /^\(?((?:19|20)\d\d)\)?[\s._-]+(.+)$/.exec(s);
    if (m) return { year: m[1], album: m[2].trim() };
    const g = Albums.parseName(s, { folder: true }) || {};
    return { album: g.album || s, year: g.year || '', artist: g.artist || '' };
  }

  function guessCategory(rel, known) {
    const text = rel.album + ' ' + rel.dirName;
    if (/^various( artists)?$/i.test(rel.albumArtist) || (!rel.albumArtist && rel.artists.size >= 3)) return 'various';
    if (/soundtrack/i.test(rel.genre) || /\b(ost|soundtrack|original score)\b/i.test(text)) return 'soundtracks';
    if (/\bbootlegs?\b/i.test(text)) return 'bootlegs';
    if (/\bdemos?\b/i.test(text)) return 'demos';
    if (/\bradio (show|broadcast|session)/i.test(text)) return 'radio';
    if (/\blive (at|in|from)\b|[([]live\b/i.test(text)) return 'live';
    if (/\b(compilation|best of|greatest hits|anthology)\b/i.test(text)) return 'compilations';
    return known.has(lower(rel.artist)) ? 'discographies' : 'albums';
  }

  /* Render one file: folder levels use the release's artist, the file name keeps the track's own artist.
     %years% stays as a mark until every release of the folder is known. */
  function render(mask, values, folderTags, fileTags, ext) {
    const m = String(mask).replace(/%(suffix|years|multidisc|category)%/gi, (all, k) => {
      const key = k.toLowerCase();
      if (key === 'years') return YEARS_MARK;
      return key === 'multidisc' ? (values.multidisc ? values.multidisc + '-' : '') : plain(values[key]);
    });
    const a = Tw.namesFromMask(m, folderTags, ext), b = Tw.namesFromMask(m, fileTags, ext);
    if (!a || !b) return null;
    const folders = a.split('/'); folders.pop();
    return { folders, file: b.split('/').pop().split(YEARS_MARK).join('') };
  }

  /* input: {
       files:    [{ path, tags, lossless }]  every file of the picked folder, path relative to the picked folder
       name:     name of the picked folder
       type:     FOLDER_TYPES id
       into:     true = build the full layout in the music root, false = rename inside the picked folder
       outside:  true when the picked folder is not inside the music root
       prefix:   where the picked folder sits inside the music root ('' when it is the root or outside it)
       existing: paths of the files already in the music root, relative to it (into only)
       config, roles: { 'folder/path': role }, categories: { releaseKey: categoryId } }
     Returns { rows: [{ from, to, status, release, note, inRoot }], releases: [...] }. from is relative to the
     picked folder when it is outside the root (inRoot false), else to the destination. status: move, ok, unsure,
     skip or conflict. */
  function plan(input) {
    const cfg = cleanConfig(input.config);
    const type = byId(FOLDER_TYPES, input.type) || FOLDER_TYPES[0];
    const into = !!input.into, outside = into && !!input.outside;
    const prefix = into && !outside ? input.prefix || '' : '';
    const roles = input.roles || {};
    const existing = into ? input.existing || [] : [];
    const files = input.files.map((f) => Object.assign({}, f, { from: join(prefix, f.path), audio: AUDIO.test(f.path), tags: f.tags || {} }));

    /* Folder names that say which category a file already sits in (a re-check keeps that choice). */
    const catOfFolder = {};
    for (const c of CATEGORIES) for (const n of [cfg.categories[c.id].folder, c.folder].concat(c.aliases || [])) catOfFolder[lower(n)] = c.id;
    const groups = [cfg.lossless, cfg.lossy, cfg.other].map(lower);

    const releases = new Map();
    for (const f of files) {
      if (!f.audio) continue;
      let segs = f.path.split('/'); segs.pop();
      let disc = '';
      const dm = /^(?:cd|disc|disk)[\s._-]*(\d+)\b/i.exec(segs[segs.length - 1] || '');
      if (dm) { disc = dm[1]; segs = segs.slice(0, -1); }
      const dir = segs.join('/');

      /* Which category the file already sits in, and which role each folder above it has. */
      let placed = '', restStart = 0;
      if (type.id === 'root' || type.id === 'mixed' || (into && !outside)) {
        const fromDirs = f.from.split('/'); fromDirs.pop();
        const gi = fromDirs.findIndex((s, i) => groups.indexOf(lower(s)) >= 0 && catOfFolder[lower(fromDirs[i + 1] || '')]);
        if (gi >= 0) {
          placed = catOfFolder[lower(fromDirs[gi + 1])];
          restStart = Math.max(0, gi + 2 - (prefix ? prefix.split('/').length : 0));
        }
      }
      const rest = segs.slice(restStart);
      const cat = placed || type.category || '';
      let levels = cat ? byId(CATEGORIES, cat).levels : [];
      if (type.strip && !placed) levels = levels.slice(type.strip);
      const chain = [];
      if (type.id === 'artist' || type.id === 'label') chain.push({ role: type.id, name: input.name });
      if (type.id === 'release' && !dir) chain.push({ role: 'release', name: input.name });
      let skip = false;
      rest.forEach((s, i) => {
        const key = segs.slice(0, restStart + i + 1).join('/');
        let role = roles[key] || levels[i] || '';
        if (!role) role = i === rest.length - 1 ? 'release' : i === rest.length - 2 ? 'artist' : '';
        if (role === 'skip') skip = true;
        chain.push({ role, name: s });
      });
      const hints = {};
      for (const c of chain) for (const [k, v] of Object.entries(folderHints(c.name, c.role, cfg))) if (v) hints[k] = v;

      const t = f.tags;
      const g = Albums.parseName(baseOf(f.path)) || {};
      const tags = Object.assign({}, t);
      tags.title = t.title || g.title || baseOf(f.path).replace(/\.[^.]+$/, '');
      tags.track = t.track || g.track || '';
      tags.album = t.album || hints.album || '';
      tags.year = (String(t.year || hints.year || '').match(/(?:19|20)\d\d/) || [''])[0];
      tags.label = t.label || hints.label || '';
      tags.disc = t.disc || disc;
      tags.artist = t.artist || hints.artist || t.albumArtist || '';

      const key = dir + '|' + lower(tags.album);
      let r = releases.get(key);
      if (!r) {
        r = { key, dir, dirName: segs[segs.length - 1] || input.name || '', album: tags.album, albumArtist: '', folderArtist: hints.artist || '', label: '', year: '', genre: '', placed, skip, artists: new Set(), discs: new Set(), lossless: true, files: [] };
        releases.set(key, r);
      }
      r.albumArtist = r.albumArtist || t.albumArtist || '';
      r.label = r.label || tags.label;
      r.genre = r.genre || t.genre || '';
      if (tags.year && (!r.year || tags.year < r.year)) r.year = tags.year;
      if (tags.artist) r.artists.add(lower(tags.artist));
      if (tags.disc) r.discs.add(Tw.tagNum(tags.disc));
      if (!f.lossless) r.lossless = false;
      r.files.push({ f, tags });
    }

    /* Artists with more than one album belong in Discographies; so do artists who already have a discography there. */
    const albumsOf = {};
    for (const r of releases.values()) {
      const first = r.files.find((x) => x.tags.artist);
      /* Tags win when they agree; the folder name settles releases with guest artists. */
      const one = r.artists.size === 1 && first ? first.tags.artist : '';
      r.artist = r.albumArtist || one || r.folderArtist || (first ? first.tags.artist : '');
      if (r.artist) (albumsOf[lower(r.artist)] = albumsOf[lower(r.artist)] || new Set()).add(lower(r.album));
    }
    const known = new Set(Object.keys(albumsOf).filter((a) => albumsOf[a].size > 1));
    const discDirs = [cfg.lossless, cfg.lossy].map((g) => lower(g + '/' + cfg.categories.discographies.folder) + '/');
    for (const p of existing) {
      const d = discDirs.find((x) => lower(p).startsWith(x));
      if (!d) continue;
      const h = folderHints(p.slice(d.length).split('/')[0], 'artist', cfg);
      if (h.artist) known.add(lower(h.artist));
    }

    const full = into || type.id === 'root' || type.id === 'mixed';
    const rows = [], named = new Map();
    for (const r of releases.values()) {
      const override = input.categories && input.categories[r.key];
      let cat = override || (r.placed && r.placed !== 'unsorted' ? r.placed : '') || type.category || guessCategory(r, known);
      if (cat === 'various' && !r.albumArtist) r.artist = 'Various Artists';
      const needs = [];
      if (cat !== 'unsorted') {
        if (!r.album) needs.push('album');
        if (!r.artist && ['compilations', 'soundtracks', 'various', 'radio'].indexOf(cat) < 0) needs.push('artist');
        if (cat === 'labels' && !r.label) needs.push('label');
      }
      if (needs.length) cat = 'unsorted';
      r.category = cat;
      r.note = needs.length ? 'no ' + needs.join(' or ') + ' in the tags or folder names' : '';
      const catDir = full ? categoryDir(cfg, cat, r.lossless) : '';
      for (const x of r.files) {
        const row = { from: x.f.from, to: x.f.from, status: 'ok', release: r.key, note: r.note, inRoot: !outside };
        rows.push(row);
        if (r.skip) { row.status = 'skip'; row.note = 'folder marked skip'; continue; }
        if (cat === 'unsorted') {
          row.status = 'unsure';
          const here = !outside && lower(x.f.from).startsWith(lower(categoryDir(cfg, 'unsorted')) + '/');
          if (full && !here) row.to = join(catDir, outside ? input.name : '', x.f.path);
          continue;
        }
        const ext = (/\.[^.]+$/.exec(x.f.path) || [''])[0];
        const conf = cfg.categories[cat];
        const values = { suffix: conf.suffix, category: conf.folder, multidisc: r.discs.size > 1 ? Tw.tagNum(x.tags.disc) || '1' : '' };
        const folderTags = Object.assign({}, x.tags, { artist: r.artist, albumArtist: r.artist, album: r.album, year: r.year, label: r.label });
        const out = render(conf.mask, values, folderTags, x.tags, ext);
        if (!out) { row.status = 'unsure'; row.note = 'the name format gives an empty name'; continue; }
        const folders = out.folders.slice(full ? 0 : Math.min(type.strip || 0, out.folders.length));
        row.status = 'move';
        row.parts = { catDir, folders, file: out.file };
        if (folders.length && folders[0].indexOf(YEARS_MARK) >= 0) {
          const k = lower(join(catDir, folders[0]));
          if (!named.has(k)) named.set(k, { catDir, template: folders[0], years: new Set(), rows: [] });
          const n = named.get(k);
          if (r.year) n.years.add(r.year);
          n.rows.push(row);
        }
      }
    }

    /* Year range of a named folder: the releases moving in plus those already inside it. */
    const incoming = new Set(outside ? [] : files.map((f) => lower(f.from)));
    for (const n of named.values()) {
      const want = yearKey(n.template);
      const found = [];
      for (const p of existing) {
        if (incoming.has(lower(p)) || (n.catDir && !lower(p).startsWith(lower(n.catDir) + '/'))) continue;
        const segs = p.slice(n.catDir ? n.catDir.length + 1 : 0).split('/');
        if (segs.length < 2 || yearKey(segs[0]) !== want) continue;
        const y = segs.length > 2 && /\(((?:19|20)\d\d)\)/.exec(segs[1]);
        if (y) n.years.add(y[1]);
        found.push({ p, folder: segs[0], rest: segs.slice(1).join('/') });
      }
      const ys = [...n.years].sort();
      const text = ys.length ? (ys[0] === ys[ys.length - 1] ? ys[0] : ys[0] + '-' + ys[ys.length - 1]) : '';
      const name = n.template.split(YEARS_MARK).join(text).replace(/\(\s*\)|\[\s*\]/g, '').replace(/\s+/g, ' ').trim();
      for (const row of n.rows) row.parts.folders[0] = name;
      for (const x of found) {
        if (x.folder === name) continue;
        rows.push({ from: x.p, to: join(n.catDir, name, x.rest), status: 'move', release: '', note: 'the year range of the folder changes', inRoot: true });
      }
    }
    for (const row of rows) {
      if (!row.parts) continue;
      row.to = join(row.parts.catDir, row.parts.folders.join('/'), row.parts.file);
      if (!outside && row.to === row.from) row.status = 'ok';
      delete row.parts;
    }

    followers(files, rows, type, outside);

    /* Never overwrite: two files for one name, or a file already there that does not move. */
    const moving = new Set(rows.filter((r) => r.inRoot && isMoving(r)).map((r) => lower(r.from)));
    const inDest = outside ? existing : existing.concat(files.map((f) => f.from));
    const taken = new Set(inDest.map(lower).filter((p) => !moving.has(p)));
    for (const row of rows) {
      if (!isMoving(row)) continue;
      if (taken.has(lower(row.to))) { row.status = 'conflict'; row.note = 'a file with this name is already there'; }
      else taken.add(lower(row.to));
    }
    return { rows, releases: [...releases.values()].map((r) => ({ key: r.key, dir: r.dir, album: r.album, artist: r.artist, year: r.year, category: r.category, lossless: r.lossless, count: r.files.length, note: r.note })) };
  }

  /* Covers, cue sheets, logs and other files move with the music of their folder. */
  function followers(files, rows, type, outside) {
    const moveTo = new Map(rows.map((r) => [r.from, isMoving(r) ? r.to : r.from]));
    const audio = files.filter((f) => f.audio && moveTo.has(f.from));
    const movingFrom = new Set(rows.filter(isMoving).map((r) => r.from));
    const under = (d) => audio.filter((a) => !d || a.path.startsWith(d + '/'));
    for (const f of files) {
      if (f.audio) continue;
      const row = { from: f.from, to: f.from, status: 'ok', release: '', note: '', inRoot: !outside };
      rows.push(row);
      let dir = dirOf(f.path), sub = '';
      while (dir && !under(dir).length) { sub = join(baseOf(dir), sub); dir = dirOf(dir); }
      const inside = under(dir);
      if ((!dir && type.id !== 'release') || !inside.length) continue;
      const own = inside.filter((a) => dirOf(a.path) === dir);
      const dest = (own.length ? own : inside).map((a) => dirOf(moveTo.get(a.from)).split('/'))
        .reduce((p, s) => { let i = 0; while (i < p.length && p[i] === s[i]) i++; return p.slice(0, i); }).join('/');
      if (!dest) continue;
      const set = new Set(inside.map((a) => a.from));
      if (audio.some((a) => !set.has(a.from) && moveTo.get(a.from).startsWith(dest + '/'))) continue;
      row.to = join(dest, sub, baseOf(f.path));
      if (outside ? inside.some((a) => movingFrom.has(a.from)) : row.to !== row.from) row.status = 'move';
    }
  }

  const api = { AUDIO, CATEGORIES, FOLDER_TYPES, ROLES, defaultConfig, cleanConfig, skeleton, isLossless, folderHints, isMoving, plan };
  if (inNode) module.exports = api;
  root.FileCraftOrganize = api;
})(typeof window !== 'undefined' ? window : globalThis);
