/* Library mode — pure logic: shelves, names, series, sorting, file actions.
   Browser and Node. API: window.FileCraftLibCore */
(function (root) {
  'use strict';

  const SHELVES = [
    { id: 'music', label: 'Music' },
    { id: 'video', label: 'Movies & TV' },
    { id: 'books', label: 'Books' },
    { id: 'comics', label: 'Comics' },
    { id: 'magazines', label: 'Magazines' },
    { id: 'newspapers', label: 'Newspapers' },
  ];

  const AUDIO = /\.(mp3|flac|m4a|m4b|aac|ogg|oga|opus|wav|wma|aiff?|alac|ape|wv)$/i;
  const VIDEO = /\.(mp4|m4v|mkv|webm|mov|avi|wmv|mpg|mpeg|m2ts|ogv|flv)$/i;
  const COMIC = /\.(cbz|cbt|cbr|cb7)$/i;
  const BOOK = /(\.fb2\.zip|\.(epub|mobi|azw|azw3|prc|fb2|fbz|djvu|djv|lit|lrf))$/i;
  const DOC = /\.(pdf|txt|md|html?|xhtml)$/i;

  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

  function ext(name) {
    const m = /\.([^./\\]+)$/.exec(String(name || ''));
    return m ? m[1].toLowerCase() : '';
  }
  function stem(name) {
    return String(name || '').replace(/\.fb2\.zip$/i, '').replace(/\.[^./\\]{1,8}$/, '');
  }
  function tidy(s) {
    let v = String(s == null ? '' : s).replace(/_/g, ' ');
    if (!/\s/.test(v)) v = v.replace(/\./g, ' ');
    return v.replace(/\s+/g, ' ').replace(/^[\s\-–.,]+|[\s\-–.,]+$/g, '');
  }
  const pad = (n) => String(n).padStart(2, '0');

  /* Which shelf a file belongs on. Folder names decide for PDF and text, which have
     no fixed meaning; outside a telling folder they count as books. */
  function shelfFor(name, path) {
    const dirs = String(path || name || '').toLowerCase().replace(/\\/g, '/').split('/').slice(0, -1).join('/');
    if (AUDIO.test(name)) return 'music';
    if (VIDEO.test(name)) return 'video';
    if (COMIC.test(name)) return 'comics';
    if (BOOK.test(name) || DOC.test(name)) {
      if (/newspaper|\bnews\b|gazette/.test(dirs)) return 'newspapers';
      if (/magazine|\bmags?\b|periodical/.test(dirs)) return 'magazines';
      if (/comic|manga|graphic.?novel/.test(dirs)) return 'comics';
      return 'books';
    }
    return '';
  }

  function parseDate(s) {
    const mon = (x) => pad(MONTHS.indexOf(x.toLowerCase().slice(0, 3)) + 1);
    const year = '((?:19|20)\\d\\d)';
    const tries = [
      [/\b((?:19|20)\d\d)[-._ ](0[1-9]|1[0-2])[-._ ](0[1-9]|[12]\d|3[01])\b/, (m) => m[1] + '-' + m[2] + '-' + m[3]],
      [new RegExp('\\b([0-3]?\\d)(?:st|nd|rd|th)?[-._ ]+' + MONTH_RE + '[-._, ]+' + year + '\\b', 'i'), (m) => m[3] + '-' + mon(m[2]) + '-' + pad(m[1])],
      [new RegExp('\\b' + MONTH_RE + '[-._ ]+([0-3]?\\d)(?:st|nd|rd|th)?[-._, ]+' + year + '\\b', 'i'), (m) => m[3] + '-' + mon(m[1]) + '-' + pad(m[2])],
      [new RegExp('\\b' + MONTH_RE + '[-._, ]+' + year + '\\b', 'i'), (m) => m[2] + '-' + mon(m[1])],
      [/\b((?:19|20)\d\d)[-._ ](0[1-9]|1[0-2])\b/, (m) => m[1] + '-' + m[2]],
    ];
    for (const [re, build] of tries) {
      const m = re.exec(s);
      if (m) return { date: build(m), match: m[0] };
    }
    return null;
  }

  /* Title, series and order from the file name and folders. */
  function parseName(name, path, shelf) {
    const parts = String(path || name || '').replace(/\\/g, '/').split('/').filter(Boolean);
    const parent = parts.length > 1 ? parts[parts.length - 2] : '';
    const grand = parts.length > 2 ? parts[parts.length - 3] : '';
    let s = stem(name);
    const out = { title: tidy(s) || name, series: '', index: null, season: null, year: '', date: '', author: '' };
    const y = /[([]((?:19|20)\d\d)[)\]]/.exec(s);
    if (y) out.year = y[1];
    s = s.replace(/[([][^)\]]*[)\]]/g, ' ').trim();
    let m;
    if (shelf === 'video') {
      m = /^(.*?)[-._ ]*\bs(\d{1,2})[-._ ]?e(\d{1,3})(?!\d)(.*)$/i.exec(s) || /^(.*?)[-._ ]*\b(\d{1,2})x(\d{2,3})(?!\d)(.*)$/i.exec(s);
      if (m) {
        const seasonDir = /^(season|series)[ ._-]*\d+$/i.test(parent);
        out.series = tidy(m[1]) || tidy(seasonDir ? grand : parent);
        out.season = Number(m[2]);
        out.index = Number(m[3]);
        const ep = tidy(m[4].replace(/\b(480p|720p|1080p|2160p|web|bluray|hdtv|x26[45]|h ?26[45])\b.*$/i, ''));
        out.title = 'S' + pad(out.season) + 'E' + pad(out.index) + (ep ? ' ' + ep : '');
        return out;
      }
      m = /^(.*?)[-._ ]+((?:19|20)\d\d)\b/.exec(s);
      if (m) { out.title = tidy(m[1]); out.year = out.year || m[2]; }
      else out.title = tidy(s) || out.title;
      return out;
    }
    if (shelf === 'magazines' || shelf === 'newspapers') {
      const d = parseDate(s);
      if (d) { out.date = d.date; out.year = d.date.slice(0, 4); s = s.replace(d.match, ' '); }
      const iss = /(?:\bissue|\bno\.?|#)[ ._-]*(\d{1,5})\b/i.exec(s);
      if (iss) { out.index = Number(iss[1]); s = s.replace(iss[0], ' '); }
      out.series = tidy(s) || tidy(parent);
      out.title = out.series + (out.date ? ' — ' + out.date : out.index != null ? ' #' + out.index : '');
      return out;
    }
    if (shelf === 'comics') {
      m = /^(.*?)\s*(?:#\s*|\b(?:v|vol|volume)\.?\s*)?\b(\d{1,4}(?:\.\d)?)$/i.exec(tidy(s));
      if (m) {
        out.series = tidy(m[1].replace(/\b(?:v|vol|volume)\.?\s*\d+$/i, '')) || tidy(parent);
        out.index = Number(m[2]);
      }
      return out;
    }
    if (shelf === 'books') {
      /* "Author - Series 02 - Title", "Series Book 2 - Title", "Author - Title" */
      m = /^(.*?)(?:[ ,]+(?:book|vol\.?))?[ #]+(\d{1,3}(?:\.\d)?)\s+-\s+(.+)$/i.exec(s);
      if (m && tidy(m[1])) {
        const a = /^(.*?)\s-\s(.*)$/.exec(m[1]);
        if (a) out.author = tidy(a[1]);
        out.series = tidy(a ? a[2] : m[1]);
        out.index = Number(m[2]);
        out.title = tidy(m[3]);
        return out;
      }
      m = /^(.+?)\s-\s(.+)$/.exec(s);
      if (m) { out.author = tidy(m[1]); out.title = tidy(m[2]); }
    }
    return out;
  }

  function makeItem(rec) {
    const shelf = rec.shelf || shelfFor(rec.name, rec.path);
    const base = parseName(rec.name, rec.path, shelf);
    const item = Object.assign({ artist: '', album: '', disc: null, added: 0 }, base, { shelf: shelf, ext: ext(rec.name) });
    for (const k of Object.keys(rec)) if (rec[k] !== '' && rec[k] != null) item[k] = rec[k];
    return item;
  }

  /* Merge metadata over an item; empty values never erase what is known. */
  function applyMeta(item, meta) {
    for (const k of Object.keys(meta || {})) if (meta[k] !== '' && meta[k] != null) item[k] = meta[k];
    return item;
  }

  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const cmp = (a, b) => collator.compare(String(a || ''), String(b || ''));
  const num = (v) => (v == null || v === '' ? Infinity : Number(v));
  const diff = (a, b) => (num(a) === num(b) ? 0 : num(a) < num(b) ? -1 : 1);
  const seriesOrder = (a, b) => diff(a.season, b.season) || diff(a.disc, b.disc) || diff(a.index, b.index) || cmp(a.date, b.date) || cmp(a.title, b.title);
  const groupKey = (item) => (item.shelf === 'music' ? item.album : item.series) || '';

  function matches(item, query) {
    const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const hay = [item.title, item.series, item.author, item.artist, item.album, item.name, item.year, item.date].join(' ').toLowerCase();
    return words.every((w) => hay.indexOf(w) !== -1);
  }

  function sortItems(items, sort) {
    const list = items.slice();
    if (sort === 'added') return list.sort((a, b) => (b.added || 0) - (a.added || 0) || cmp(a.title, b.title));
    if (sort === 'year') return list.sort((a, b) => cmp(b.date || b.year, a.date || a.year) || cmp(a.title, b.title));
    if (sort === 'author') return list.sort((a, b) => cmp(a.author || a.artist, b.author || b.artist) || cmp(a.title, b.title));
    return list.sort((a, b) => cmp(a.title, b.title));
  }

  /* Shelf view: series (or albums) of two or more become one group, in reading order. */
  function group(items, sort) {
    const groups = new Map();
    const singles = [];
    for (const it of items) {
      const key = groupKey(it);
      if (!key) { singles.push(it); continue; }
      const k = it.shelf + '|' + key.toLowerCase();
      if (!groups.has(k)) groups.set(k, { group: true, key: k, title: key, shelf: it.shelf, items: [] });
      groups.get(k).items.push(it);
    }
    const out = [];
    for (const g of groups.values()) {
      if (g.items.length < 2) { singles.push(g.items[0]); continue; }
      g.items.sort(seriesOrder);
      const head = g.items[0];
      g.author = head.author;
      g.artist = head.albumArtist || head.artist;
      g.year = head.year;
      g.date = g.items[g.items.length - 1].date;
      g.added = g.items.reduce((m, x) => Math.max(m, x.added || 0), 0);
      out.push(g);
    }
    return sortItems(out.concat(singles), sort);
  }

  /* The item after this one in its series or album, or null. */
  function nextInSeries(items, item) {
    const key = groupKey(item).toLowerCase();
    if (!key) return null;
    const same = items.filter((x) => x.shelf === item.shelf && groupKey(x).toLowerCase() === key).sort(seriesOrder);
    const i = same.findIndex((x) => x.id === item.id);
    return i >= 0 && i + 1 < same.length ? same[i + 1] : null;
  }

  function continueList(items, progress, limit) {
    const byId = new Map(items.map((x) => [x.id, x]));
    return Object.keys(progress || {})
      .filter((id) => byId.has(id) && !progress[id].done && progress[id].fraction > 0)
      .sort((a, b) => (progress[b].at || 0) - (progress[a].at || 0))
      .slice(0, limit || 12)
      .map((id) => byId.get(id));
  }

  /* One card per book when a folder holds several formats of it (Calibre does this). */
  const FORMAT_RANK = ['epub', 'pdf', 'azw3', 'mobi', 'azw', 'fb2', 'txt'];
  function mergeFormats(items, calibreDirs) {
    const out = [], seen = new Map();
    for (const it of items) {
      const dir = String(it.path || '').split('/').slice(0, -1).join('/');
      if (!calibreDirs.has(dir)) { out.push(it); continue; }
      if (!seen.has(dir)) { seen.set(dir, []); }
      seen.get(dir).push(it);
    }
    const rank = (x) => { const i = FORMAT_RANK.indexOf(x.ext); return i < 0 ? 99 : i; };
    for (const list of seen.values()) {
      list.sort((a, b) => rank(a) - rank(b));
      list[0].formats = list.map((x) => x.ext);
      out.push(list[0]);
    }
    return out;
  }

  /* "What can I do with this file": a registry other apps can add to.
     register({ id, label, order, test(item), run(item) }). */
  const actions = [];
  function registerAction(action) {
    const i = actions.findIndex((a) => a.id === action.id);
    if (i >= 0) actions.splice(i, 1);
    actions.push(action);
    actions.sort((a, b) => (a.order || 100) - (b.order || 100));
  }
  function actionsFor(item) {
    return actions.filter((a) => { try { return a.test(item); } catch (e) { return false; } });
  }

  const api = { SHELVES, AUDIO, VIDEO, ext, stem, tidy, shelfFor, parseDate, parseName, makeItem, applyMeta, matches, sortItems, group, seriesOrder, nextInSeries, continueList, mergeFormats, cmp, registerAction, actionsFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftLibCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
