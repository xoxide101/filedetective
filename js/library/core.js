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
    /* Rare: an audio or video lesson that goes with a book. Never guessed; only put here by hand. */
    { id: 'lessons', label: 'Lessons', hint: 'Audio and video lessons for your books: set by hand (Add to Library or Move to shelf)', manual: true },
  ];

  const AUDIO = /\.(mp3|flac|m4a|m4b|aac|ogg|oga|opus|wav|wma|aiff?|alac|ape|wv)$/i;
  const VIDEO = /\.(mp4|m4v|mkv|webm|mov|avi|wmv|mpg|mpeg|m2ts|ogv|flv)$/i;
  const COMIC = /\.(cbz|cbt|cbr|cb7|cba)$/i;   // comic book archives: zip, tar, rar, 7-zip, ace (ace is shelved, not opened)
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

  /* Well-known titles, compared with everything but letters removed. A dated issue of one
     of these is shelved as a periodical even outside a telling folder. */
  const NEWSPAPER_NAMES = /wallstreetjournal|newyorktimes|financialtimes|washingtonpost|usatoday|thetimes|sundaytimes|theguardian|theobserver|dailymail|dailytelegraph|dailymirror|losangelestimes|chicagotribune|bostonglobe|newyorkpost|globeandmail|torontostar|lemonde/;
  const MAGAZINE_NAMES = /theeconomist|newyorker|nationalgeographic|timemagazine|newscientist|scientificamerican|forbesmagazine|wiredmagazine|barrons|vogue|readersdigest|womensweekly|bettercooking|deliciousmagazine|goodfood|topgear|pcgamer|magazine/;
  /* Titles that mean a magazine even when the file name carries no date. */
  const MAGAZINE_ALWAYS = /gourmettraveller/;
  /* Raise when the shelf guess changes, so followed files are read again. */
  const RULES = 2;

  /* Which shelves a file can be put on by hand. */
  function canShelve(name, shelf) {
    if (AUDIO.test(name)) return shelf === 'music' || shelf === 'books' || shelf === 'lessons';
    if (VIDEO.test(name)) return shelf === 'video' || shelf === 'lessons';
    if (COMIC.test(name) || BOOK.test(name) || DOC.test(name)) return shelf !== 'music' && shelf !== 'video' && shelf !== 'lessons';
    return false;
  }

  /* Which shelf a file belongs on. Folder names decide for PDF and text, which have
     no fixed meaning; outside a telling folder, a dated issue of a known title is a
     periodical and everything else counts as a book. */
  function shelfFor(name, path) {
    const dirs = String(path || name || '').toLowerCase().replace(/\\/g, '/').split('/').slice(0, -1).join('/');
    if (AUDIO.test(name)) return 'music';
    if (VIDEO.test(name)) return 'video';
    if (COMIC.test(name)) return 'comics';
    if (BOOK.test(name) || DOC.test(name)) {
      if (/newspaper|\bnews\b|gazette/.test(dirs)) return 'newspapers';
      if (/magazine|\bmags?\b|periodical/.test(dirs)) return 'magazines';
      if (/comic|manga|graphic.?novel/.test(dirs)) return 'comics';
      const letters = stem(name).toLowerCase().replace(/[^a-z]/g, '');
      if (MAGAZINE_ALWAYS.test(letters)) return 'magazines';
      if (parseDate(stem(name))) {
        if (NEWSPAPER_NAMES.test(letters)) return 'newspapers';
        if (MAGAZINE_NAMES.test(letters)) return 'magazines';
      }
      return 'books';
    }
    return '';
  }

  function parseDate(s) {
    const mon = (x) => pad(MONTHS.indexOf(x.toLowerCase().slice(0, 3)) + 1);
    const year = '((?:19|20)\\d\\d)';
    s = String(s).replace(/_/g, ' ');
    const tries = [
      [/\b((?:19|20)\d\d)[-._ ](0[1-9]|1[0-2])[-._ ](0[1-9]|[12]\d|3[01])\b/, (m) => m[1] + '-' + m[2] + '-' + m[3]],
      [/\b((?:19|20)\d\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\b/, (m) => m[1] + '-' + m[2] + '-' + m[3]],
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

  /* "wallstreetjournal TheWallStreetJournal" -> "The Wall Street Journal". */
  function publication(s) {
    let words = tidy(s).split(' ').map((w) => (/[a-z][A-Z].*[a-z][A-Z]/.test(w) ? w.replace(/([a-z])([A-Z])/g, '$1 $2') : w)).join(' ').split(' ');
    const norm = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^the/, '');
    for (let i = 0; i < words.length && words.length > 1; i++) {
      const rest = words.slice(0, i).concat(words.slice(i + 1));
      if (words[i].length > 6 && norm(words[i]) === norm(rest.join(''))) { words = rest; break; }
    }
    return words.join(' ');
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
      s = s.replace(/_/g, ' ');
      const d = parseDate(s);
      if (d) { out.date = d.date; out.year = d.date.slice(0, 4); s = s.replace(d.match, ' '); }
      const iss = /(?:\bissue|\bno\.?|#)[ ._-]*(\d{1,5})\b/i.exec(s);
      if (iss) { out.index = Number(iss[1]); s = s.replace(iss[0], ' '); }
      out.series = publication(s) || tidy(parent);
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
    /* A lesson is named like the book it teaches: "Author - Title", "Series 02 - Title". */
    if (shelf === 'books' || shelf === 'lessons') {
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
      if (m) {
        const left = tidy(m[1]), right = tidy(m[2]);
        /* "Title - Second Edition", "Title - Volume 2": the part after the dash belongs to the title */
        if (EDITION.test(right)) { out.title = left + ', ' + right; return out; }
        /* "Author - Title" only when the left part looks like a person's name; "Title - Author" when the right part does */
        const words = (t) => t.split(/\s+/).length, l = nameLike(left), r = nameLike(right);
        if (l && r && words(left) === 1 && words(right) > 1) { out.author = right; out.title = left; }   /* "Dune - Frank Herbert" */
        else if (l) { out.author = left; out.title = right; }
        else if (r) { out.author = right; out.title = left; }
        else out.title = left + ' - ' + right;
      }
    }
    return out;
  }
  const EDITION = /^(?:(?:the\s+)?(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d+(?:st|nd|rd|th))\s+(?:edition|ed\.?)|(?:revised|updated|expanded|new|international|special|anniversary|deluxe|illustrated|annotated|complete)(?:\s+(?:and\s+\w+\s+)?edition)?|(?:vol(?:ume)?|part|book|tome)\.?\s*[\dIVXLC]+|\w+\s+edition)$/i;
  const TITLE_WORDS = /\b(?:guide|handbook|cookbook|manual|engine|programming|learning|learn|introduction|beginners?|mastering|essentials?|development|developers?|edition|fundamentals|practical|complete|projects?|tutorial|reference|bible|recipes|design|hands-on|quick|start|advanced|primer|workbook|for|with|the|of|and|in|to|a|an|how|your)\b/i;
  /* A person's name, or two or three joined by & / and / ,: 1–4 capitalised words each, no digits, no title words. */
  function nameLike(t) {
    const s = String(t || '').trim();
    if (!s || /\d/.test(s) || s.length > 60) return false;
    const people = s.split(/\s*(?:&|,|\band\b)\s*/i).filter(Boolean);
    if (!people.length || people.length > 4) return false;
    return people.every((p) => {
      const w = p.split(/\s+/);
      return w.length >= 1 && w.length <= 4 && w.every((x) => /^(?:[A-Z\u00C0-\u024F][\w\u00C0-\u024F'’.-]*|[A-Z]\.|(?:van|von|de|da|del|der|di|du|la|le|bin|ibn|al)$)/.test(x)) && !TITLE_WORDS.test(p);
    });
  }

  function makeItem(rec) {
    const shelf = rec.shelf || shelfFor(rec.name, rec.path);
    const base = parseName(rec.name, rec.path, shelf);
    const item = Object.assign({ artist: '', album: '', disc: null, added: 0 }, base, { shelf: shelf, ext: ext(rec.name) });
    for (const k of Object.keys(rec)) if (rec[k] !== '' && rec[k] != null) item[k] = rec[k];
    return item;
  }

  /* The title as shown on a spine: format words, ISBNs and export timestamps dropped. Nothing is renamed. */
  function spineTitle(title) {
    const raw = String(title == null ? '' : title);
    const trim = (v) => v.replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—.,:;]+|[\s\-–—.,:;(\[]+$/g, '');
    let s = trim(raw.replace(/_/g, ' ')
      .replace(/\b\d{4}-\d\d-\d\d[T ]\d\d[-:.]\d\d(?:[-:.]\d\d(?:\.\d+)?)?Z?(?![A-Za-z0-9])/gi, ' ')
      .replace(/\b(?:e?isbn(?:[- ]?1[03])?[-: ]*)?(?:97[89](?:[- ]?\d){10}|\d{9}[\dX])\b/gi, ' ')
      .replace(/\bweb[- ]?pdf\b/gi, ' '));
    for (;;) {
      const m = /([\s\-–—.,(\[]+)(?:pdf|epub|mobi|azw3|e-?book|retail)[)\]]?$/i.exec(s);
      if (!m) break;
      const rest = trim(s.slice(0, m.index));
      // "Learning PDF" is a title; a bracketed or dashed "PDF" is only a label.
      if (!rest || (!/[\-–—.,(\[]/.test(m[1]) && !/\s/.test(rest))) break;
      s = rest;
    }
    return s || raw;
  }

  /* Shelf entries for one spine each: the same title in different formats shares a spine.
     Returns arrays; every entry is kept. */
  function spineSets(entries) {
    const sets = [], byKey = new Map();
    const exts = (e) => e.formats || [e.ext];
    for (const e of entries) {
      const key = e.group ? '' : spineTitle(e.title).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
      if (key.length < 4) { sets.push([e]); continue; }
      const k = e.shelf + '|' + key;
      const who = String(e.author || e.artist || '').toLowerCase();
      const hit = (byKey.get(k) || []).find((set) => set.every((o) => {
        const other = String(o.author || o.artist || '').toLowerCase();
        return (!who || !other || who === other) && !exts(o).some((x) => exts(e).includes(x));
      }));
      if (hit) { hit.push(e); continue; }
      const set = [e];
      sets.push(set);
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(set);
    }
    return sets;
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

  /* Leading words that don't count when sorting. A word ending in an apostrophe needs no space after it. */
  const ARTICLES = ['the', 'a', 'an'];
  let articles = ARTICLES;
  function setArticles(list) {
    articles = Array.isArray(list) ? list.map((w) => String(w).trim().toLowerCase().replace(/’/g, "'")).filter(Boolean) : ARTICLES;
    return articles;
  }

  /* "The Hobbit" sorts as "Hobbit". Only for ordering: nothing shown or saved changes. */
  function sortName(s) {
    const v = String(s || '').replace(/^[^\p{L}\p{N}]+/u, '');
    const low = v.toLowerCase().replace(/’/g, "'");
    for (const a of articles) {
      if (!low.startsWith(a)) continue;
      if (!a.endsWith("'") && !/\s/.test(low[a.length] || '')) continue;
      const rest = v.slice(a.length).replace(/^[^\p{L}\p{N}]+/u, '');
      if (rest) return rest;
    }
    return v || String(s || '');
  }

  const PARTICLES = /^(van|von|de|del|della|den|der|di|da|du|la|le|ten|ter)$/i;
  const SUFFIX = /^(jr|sr|ii|iii|iv|phd|md)\.?$/i;
  /* "Ursula K. Le Guin" -> "Le Guin, Ursula K.". Names already written surname first are kept. */
  function lastFirst(name) {
    let v = String(name || '').trim();
    const comma = v.split(',').map((x) => x.trim()).filter(Boolean);
    if (comma.length > 1) {
      if (!/\s/.test(comma[0]) && !SUFFIX.test(comma[1])) return v;
      v = comma[0]; // several authors: the first one files the book
    }
    const words = v.split(/\s*(?:&|;|\band\b)\s*/i)[0].split(/\s+/);
    while (words.length > 1 && SUFFIX.test(words[words.length - 1])) words.pop();
    let i = words.length - 1;
    while (i > 1 && PARTICLES.test(words[i - 1])) i--;
    return i > 0 ? words.slice(i).join(' ') + ', ' + words.slice(0, i).join(' ') : words[0] || '';
  }

  /* What an item is filed under for a sort; '' when it has nothing to file it by. */
  function sortKey(item, sort) {
    if (sort === 'author') {
      return item.shelf === 'music' || item.shelf === 'video' ? sortName(item.artist || item.author) : lastFirst(item.author || item.artist);
    }
    if (sort === 'series') return sortName(item.series || item.album);
    if (sort === 'dewey') return item.dewey || '';
    if (sort === 'section') return item.sectionId ? item.sectionName || '' : '';   // Unsorted stays at the end
    if (sort === 'subject') return item.subject || '';
    return sortName(item.title);
  }

  /* The jump bar letter: A-Z (accents ignored), 0-9, or # for anything else. */
  function letterOf(key) {
    const c = String(key || '').normalize('NFD').charAt(0).toUpperCase();
    return c >= 'A' && c <= 'Z' ? c : c >= '0' && c <= '9' ? '0–9' : '#';
  }

  /* `reverse` flips the order; entries with nothing to sort by stay at the end either way. */
  function sortItems(items, sort, reverse) {
    const dir = reverse ? -1 : 1;
    const rows = items.map((item) => ({
      item,
      key: sort === 'added' ? item.added || 0 : sort === 'year' ? String(item.date || item.year || '') : sortKey(item, sort),
      title: sortName(item.title),
    }));
    rows.sort((a, b) => {
      if (sort === 'added') return dir * (b.key - a.key || cmp(a.title, b.title));
      if (!a.key !== !b.key) return a.key ? -1 : 1;
      if (sort === 'year') return dir * (cmp(b.key, a.key) || cmp(a.title, b.title));
      // Same number: shelved by author surname, as a library would.
      if (sort === 'dewey') return dir * ((a.key < b.key ? -1 : a.key > b.key ? 1 : 0) || cmp(lastFirst(a.item.author), lastFirst(b.item.author)) || cmp(a.title, b.title));
      return dir * (cmp(a.key, b.key) || (sort === 'series' || sort === 'author' ? cmp(a.item.series, b.item.series) || seriesOrder(a.item, b.item) : 0) || cmp(a.title, b.title));
    });
    return rows.map((r) => r.item);
  }

  /* Shelf view: series (or albums) of two or more become one group, in reading order. */
  function group(items, sort, reverse) {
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
      g.series = g.title;
      g.dewey = (g.items.find((x) => x.dewey) || {}).dewey || '';
      const sec = g.items.find((x) => x.sectionId) || head;
      g.sectionId = sec.sectionId || ''; g.sectionName = sec.sectionName || ''; g.sectionWhy = sec.sectionWhy || '';
      g.subject = (g.items.find((x) => x.subject) || {}).subject || '';
      g.artist = head.albumArtist || head.artist;
      g.year = head.year;
      g.date = g.items[g.items.length - 1].date;
      g.added = g.items.reduce((m, x) => Math.max(m, x.added || 0), 0);
      out.push(g);
    }
    return sortItems(out.concat(singles), sort, reverse);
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

  /* Move an item to another shelf. What came from the file name is read again for the
     new shelf; details from tags or sidecar files are kept. */
  function reshelve(item, shelf) {
    const before = parseName(item.name, item.path, item.shelf);
    const after = parseName(item.name, item.path, shelf);
    const out = Object.assign({}, item, { shelf: shelf });
    for (const k of Object.keys(after)) if (out[k] == null || out[k] === '' || out[k] === before[k]) out[k] = after[k];
    return out;
  }

  /* One entry per identical content hash; the others are listed in `copies`, never deleted.
     `score` picks which copy to show (higher wins). */
  function dedupe(items, score) {
    const rank = score || (() => 0);
    /* A file FileCraft already had may not be readable yet to hash: same name and size is enough for those. */
    const named = (it) => String(it.name).toLowerCase() + '|' + it.size + '|' + it.shelf;
    const linked = new Set(items.filter((i) => i.linked && i.size).map(named));
    const hashed = new Map();
    for (const it of items) if (it.hash) hashed.set(named(it), it.hash + '|' + it.size + '|' + it.shelf);
    const byHash = new Map();
    for (const it of items) {
      let k;
      if (it.hash) k = it.hash + '|' + it.size + '|' + it.shelf;
      else if (linked.has(named(it))) k = hashed.get(named(it)) || 'named|' + named(it);
      else continue;
      if (!byHash.has(k)) byHash.set(k, []);
      byHash.get(k).push(it);
    }
    const hidden = new Set(), shown = new Map();
    for (const list of byHash.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => rank(b) - rank(a) || (a.added || 0) - (b.added || 0) || cmp(a.path, b.path));
      shown.set(list[0].id, Object.assign({}, list[0], { copies: list.slice(1).map((x) => x.path) }));
      for (const x of list.slice(1)) hidden.add(x.id);
    }
    return items.filter((i) => !hidden.has(i.id)).map((i) => shown.get(i.id) || i);
  }

  /* The same book in several formats (the EPUB and the PDF of one title): one entry, the others listed in `formats`
     ({ id, ext, path } each, the shown one first). Same title as on the spine; authors must agree when both are known.
     Two files of the same format stay apart (they may be different editions). `pick` ranks which format to show. */
  /* An item's formats as { id, ext, path }: a Calibre folder's other formats (kept as a list of extensions) sit
     beside the shown file with the same name. */
  function formatsOf(it) {
    const list = Array.isArray(it.formats) && it.formats.length ? it.formats : [it.ext];
    return list.map((f) => typeof f === 'object' ? f : f === it.ext ? { id: it.id, ext: it.ext, path: it.path }
      : { id: it.id + '#' + f, ext: f, path: String(it.path || '').replace(/\.[^./]+$/, '.' + f), of: it.id });
  }
  const FORMAT_ORDER = ['epub', 'azw3', 'kfx', 'mobi', 'azw', 'fb2', 'pdf', 'djvu', 'djv', 'cbz', 'cbr', 'cb7', 'cbt', 'cba', 'txt'];
  const letters = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  function joinFormats(items, pick) {
    const rank = pick || ((i) => -Math.max(0, FORMAT_ORDER.indexOf(i.ext)));
    const byTitle = new Map();
    for (const it of items) {
      if (it.shelf === 'music' || it.shelf === 'video') continue;
      const t = letters(spineTitle(it.title));
      if (t.length < 3) continue;
      const k = it.shelf + '|' + t;
      if (!byTitle.has(k)) byTitle.set(k, []);
      byTitle.get(k).push(it);
    }
    const hidden = new Set(), shown = new Map();
    for (const list of byTitle.values()) {
      if (list.length < 2) continue;
      const authors = new Set(list.map((i) => letters(i.author)).filter(Boolean));
      const sets = authors.size > 1 ? [...authors].map((a) => list.filter((i) => letters(i.author) === a)) : [list];
      for (const set of sets) {
        const one = new Map();   // one file per format
        for (const it of set.slice().sort((a, b) => rank(b) - rank(a))) if (!one.has(it.ext)) one.set(it.ext, it);
        if (one.size < 2) continue;
        const files = [...one.values()];
        shown.set(files[0].id, Object.assign({}, files[0], { formats: [].concat(...files.map(formatsOf)).filter((f, i, all) => all.findIndex((g) => g.ext === f.ext) === i) }));
        for (const x of files.slice(1)) hidden.add(x.id);
      }
    }
    return items.filter((i) => !hidden.has(i.id)).map((i) => shown.get(i.id) || i);
  }

  /* The same kind of file as `like`, for "find more like this" in a folder. */
  function similar(name, like) {
    if (AUDIO.test(like)) return AUDIO.test(name);
    if (VIDEO.test(like)) return VIDEO.test(name);
    if (COMIC.test(like)) return COMIC.test(name);
    return ext(name) === ext(like);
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

  const api = { RULES, SHELVES, AUDIO, VIDEO, canShelve, reshelve, dedupe, joinFormats, formatsOf, FORMAT_ORDER, similar, ext, stem, tidy, shelfFor, parseDate, parseName, makeItem, applyMeta, matches, sortItems, group, seriesOrder, nextInSeries, continueList, mergeFormats, cmp, registerAction, actionsFor, spineTitle, spineSets, ARTICLES, setArticles, sortName, lastFirst, sortKey, letterOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftLibCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
