/* Library mode — read-only importers for other library apps. Pure; browser and Node.
   Calibre OPF, ComicInfo.xml, Kodi .nfo, iTunes / Apple Music XML, OPDS,
   Jellyfin, Plex, Audiobookshelf. API: window.FileCraftLibImports */
(function (root) {
  'use strict';

  /* Small XML reader. It ignores DTDs and custom entities, so untrusted XML
     cannot expand or fetch anything. */
  const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function unescapeXml(s) {
    return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] !== '#') return Object.prototype.hasOwnProperty.call(NAMED, e) ? NAMED[e] : m;
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    });
  }
  function parseXml(text) {
    const doc = { name: '#doc', local: '#doc', attrs: {}, children: [], text: '' };
    const stack = [doc];
    const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[?!][^>]*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
    const src = String(text || '');
    let m;
    while ((m = re.exec(src))) {
      const top = stack[stack.length - 1];
      if (m[1] !== undefined) top.text += m[1];
      else if (m[2] !== undefined) {
        for (let i = stack.length - 1; i > 0; i--) if (stack[i].name === m[2]) { stack.length = i; break; }
      } else if (m[3] !== undefined) {
        const node = { name: m[3], local: m[3].replace(/^.*:/, ''), attrs: {}, children: [], text: '' };
        const ar = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let a;
        while ((a = ar.exec(m[4]))) node.attrs[a[1]] = unescapeXml(a[2] !== undefined ? a[2] : a[3]);
        top.children.push(node);
        if (!m[5] && stack.length < 200) stack.push(node);
      } else if (m[6] !== undefined) top.text += unescapeXml(m[6]);
    }
    return doc;
  }
  function all(node, local, out) {
    out = out || [];
    for (const c of node.children) {
      if (c.local === local) out.push(c);
      all(c, local, out);
    }
    return out;
  }
  const first = (node, local) => all(node, local)[0] || null;
  const textOf = (node, local) => { const n = node && first(node, local); return n ? n.text.trim() : ''; };
  const numOf = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
  const yearOf = (v) => { const m = /(1[5-9]|20)\d\d/.exec(String(v || '')); return m ? m[0] : ''; };

  /* Calibre writes metadata.opf and cover.jpg next to every book. */
  function opf(xml) {
    const d = parseXml(xml);
    const meta = {};
    for (const m of all(d, 'meta')) if (m.attrs.name) meta[m.attrs.name] = m.attrs.content || '';
    const creators = all(d, 'creator').filter((c) => !c.attrs['opf:role'] || c.attrs['opf:role'] === 'aut').map((c) => c.text.trim()).filter(Boolean);
    return Object.assign({
      title: textOf(d, 'title'), author: creators.join(', '),
      series: meta['calibre:series'] || '', index: numOf(meta['calibre:series_index']),
      year: yearOf(textOf(d, 'date')),
    }, opfNumbers(d, meta));
  }

  /* The ISBN and Dewey number an OPF names, if any. */
  function opfNumbers(d, meta) {
    let isbn = '', ddc = '';
    for (const n of all(d, 'identifier')) {
      const scheme = String(n.attrs['opf:scheme'] || n.attrs.scheme || '').toLowerCase();
      const text = n.text.trim();
      if (!ddc && (/^(ddc|dewey)$/.test(scheme) || /^(urn:)?(ddc|dewey):/i.test(text))) ddc = text.replace(/^(urn:)?(ddc|dewey):/i, '');
      else if (!isbn && (scheme === 'isbn' || /^(urn:)?isbn:/i.test(text) || /^97[89][- \d]{10,14}$/.test(text))) isbn = text.replace(/^(urn:)?isbn:/i, '');
    }
    // EPUB 3 marks a subject's scheme with a separate <meta property="authority">.
    const dewey = new Set(all(d, 'meta').filter((m) => m.attrs.property === 'authority' && /^(ddc|dewey)$/i.test(m.text.trim())).map((m) => String(m.attrs.refines || '').replace('#', '')));
    const terms = new Map(all(d, 'meta').filter((m) => m.attrs.property === 'term').map((m) => [String(m.attrs.refines || '').replace('#', ''), m.text.trim()]));
    for (const s of all(d, 'subject')) {
      if (ddc) break;
      if (/^(ddc|dewey)$/i.test(s.attrs['opf:authority'] || s.attrs['opf:scheme'] || '') || dewey.has(s.attrs.id)) ddc = terms.get(s.attrs.id) || s.attrs['opf:term'] || s.text.trim();
    }
    // A calibre custom column called #ddc or #dewey is saved as JSON.
    for (const name of Object.keys(meta)) {
      if (ddc || !/^calibre:user_metadata:#(ddc|dewey)/i.test(name)) continue;
      try { ddc = String(JSON.parse(meta[name])['#value#'] || ''); } catch (e) { /* damaged */ }
    }
    return Object.assign({}, isbn && { isbn }, ddc && { ddc });
  }

  /* Calibre's metadata.db, read through FileCraftSqlite: book folder (lower case) -> details. */
  function calibre(db) {
    const byId = (rows) => new Map(rows.map((r) => [r.id, r]));
    const authors = byId(db.table('authors')), series = byId(db.table('series'));
    const links = (name, column, names) => {
      const out = new Map();
      for (const l of db.table(name).sort((a, b) => a.id - b.id)) {
        const hit = names.get(l[column]);
        // Calibre stores a comma inside an author's name as "|".
        if (hit) out.set(l.book, (out.get(l.book) || []).concat(String(hit.name).replace(/\|/g, ',')));
      }
      return out;
    };
    const writers = links('books_authors_link', 'author', authors);
    const inSeries = links('books_series_link', 'series', series);
    // ISBNs, and a custom column called ddc or dewey, are optional tables.
    const optional = (name) => { try { return db.table(name); } catch (e) { return []; } };
    const isbns = new Map(optional('identifiers').filter((r) => r.type === 'isbn').map((r) => [r.book, String(r.val)]));
    const numbers = new Map();
    const column = optional('custom_columns').find((c) => /^(ddc|dewey)/i.test(c.label || ''));
    if (column) {
      const values = byId(optional('custom_column_' + Number(column.id)));
      const linked = optional('books_custom_column_' + Number(column.id) + '_link');
      if (linked.length) for (const l of linked) numbers.set(l.book, String((values.get(l.value) || {}).value || ''));
      else for (const v of values.values()) numbers.set(v.book, String(v.value || ''));
    }
    const out = new Map();
    for (const b of db.table('books')) {
      const name = (inSeries.get(b.id) || [])[0] || '';
      out.set(String(b.path || '').toLowerCase(), Object.assign({
        title: b.title || '', author: (writers.get(b.id) || []).join(', '),
        series: name, index: name ? numOf(b.series_index) : null, year: yearOf(b.pubdate),
      }, isbns.has(b.id) && { isbn: isbns.get(b.id) }, numbers.get(b.id) && { ddc: numbers.get(b.id) }));
    }
    return out;
  }

  function comicInfo(xml) {
    const d = parseXml(xml);
    return {
      title: textOf(d, 'Title'), series: textOf(d, 'Series'), index: numOf(textOf(d, 'Number')),
      year: yearOf(textOf(d, 'Year')), author: textOf(d, 'Writer'),
      rtl: textOf(d, 'Manga') === 'YesAndRightToLeft' ? true : null,
    };
  }

  /* FictionBook keeps its details in <title-info>, near the start of the file. */
  function fb2(xml) {
    const head = /<title-info[\s>][\s\S]*?<\/title-info>/.exec(xml);
    if (!head) return {};
    const d = parseXml(head[0]);
    const seq = first(d, 'sequence');
    const authors = all(d, 'author').map((a) => ['first-name', 'middle-name', 'last-name'].map((n) => textOf(a, n)).filter(Boolean).join(' ') || textOf(a, 'nickname'));
    const isbn = (/<publish-info[\s>][\s\S]*?<isbn>([^<]+)<\/isbn>/.exec(xml) || [])[1];
    return Object.assign({
      title: textOf(d, 'book-title'), author: authors.filter(Boolean).join(', '),
      series: (seq && seq.attrs.name) || '', index: numOf(seq && seq.attrs.number),
    }, isbn && { isbn });
  }

  function nfo(xml) {
    const d = parseXml(xml);
    const ep = first(d, 'episodedetails');
    if (ep) return { title: textOf(ep, 'title'), series: textOf(ep, 'showtitle'), season: numOf(textOf(ep, 'season')), index: numOf(textOf(ep, 'episode')), year: yearOf(textOf(ep, 'aired')) };
    const mv = first(d, 'movie') || first(d, 'musicvideo');
    if (mv) return { title: textOf(mv, 'title'), year: yearOf(textOf(mv, 'year') || textOf(mv, 'premiered')), author: textOf(mv, 'director') };
    return {};
  }

  /* iTunes / Apple Music "Library.xml" is an Apple property list. */
  function plistValue(n) {
    if (n.local === 'dict') {
      const o = Object.create(null);
      for (let i = 0; i + 1 < n.children.length; i += 2) if (n.children[i].local === 'key') o[n.children[i].text] = plistValue(n.children[i + 1]);
      return o;
    }
    if (n.local === 'array') return n.children.map(plistValue);
    if (n.local === 'integer' || n.local === 'real') return Number(n.text);
    if (n.local === 'true') return true;
    if (n.local === 'false') return false;
    return n.text;
  }
  function itunes(xml) {
    const plist = first(parseXml(xml), 'plist');
    if (!plist || !plist.children[0]) return [];
    const tracks = plistValue(plist.children[0]).Tracks || {};
    return Object.keys(tracks).map((k) => {
      const t = tracks[k];
      let path = String(t.Location || '').replace(/^file:\/\/(localhost)?/i, '');
      try { path = decodeURIComponent(path); } catch (e) { /* keep the raw text */ }
      return {
        path: path.replace(/\\/g, '/'), title: t.Name || '', artist: t.Artist || '', albumArtist: t['Album Artist'] || '',
        album: t.Album || '', index: numOf(t['Track Number']), disc: numOf(t['Disc Number']), year: yearOf(t.Year),
      };
    });
  }
  /* Match other apps' locations to scanned files by the longest unique path tail. */
  function matchByPath(items, records) {
    const tail = (p, n) => String(p || '').toLowerCase().split('/').slice(-n).join('/');
    const out = new Map();
    for (const n of [3, 2, 1]) {
      const idx = new Map();
      for (const r of records) { const k = tail(r.path, n); idx.set(k, idx.has(k) ? null : r); }
      for (const it of items) {
        if (out.has(it.id)) continue;
        const r = idx.get(tail(it.path, n));
        if (r) out.set(it.id, r);
      }
    }
    return out;
  }

  /* ---------- servers (contacted only after the user adds a connection) ---------- */
  function resolveUrl(href, base) {
    try { const u = new URL(href, base); return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : ''; } catch (e) { return ''; }
  }
  const TYPE_EXT = [
    [/epub/, 'epub'], [/mobi|mobipocket/, 'mobi'], [/azw|amazon/, 'azw3'], [/fictionbook|fb2/, 'fb2'], [/pdf/, 'pdf'],
    [/cbz|comicbook\+zip/, 'cbz'], [/cbr|comicbook-rar/, 'cbr'], [/djvu/, 'djvu'], [/text\/plain/, 'txt'],
  ];
  const extForType = (type) => { const m = TYPE_EXT.find((x) => x[0].test(String(type || '').toLowerCase())); return m ? m[1] : ''; };
  const rank = (link) => TYPE_EXT.findIndex((x) => x[1] === extForType(link.attrs.type));

  /* One OPDS page: books, sub-catalogs and the next page. */
  function opds(xml, baseUrl) {
    const feed = first(parseXml(xml), 'feed');
    const out = { books: [], folders: [], next: '' };
    if (!feed) return out;
    for (const l of feed.children) if (l.local === 'link' && l.attrs.rel === 'next') out.next = resolveUrl(l.attrs.href, baseUrl);
    for (const e of feed.children.filter((c) => c.local === 'entry')) {
      const links = e.children.filter((c) => c.local === 'link');
      const title = textOf(e, 'title');
      const get = links.filter((l) => /opds-spec\.org\/acquisition($|\/open-access)/.test(l.attrs.rel || '') && extForType(l.attrs.type));
      if (get.length) {
        const pick = get.sort((a, b) => rank(a) - rank(b))[0];
        const img = links.find((l) => /opds-spec\.org\/image\/thumbnail/.test(l.attrs.rel || '')) || links.find((l) => /opds-spec\.org\/image/.test(l.attrs.rel || ''));
        const author = first(e, 'author');
        out.books.push({
          remoteId: textOf(e, 'id') || pick.attrs.href, title: title, author: author ? textOf(author, 'name') : '',
          ext: extForType(pick.attrs.type), url: resolveUrl(pick.attrs.href, baseUrl),
          coverUrl: img ? resolveUrl(img.attrs.href, baseUrl) : '',
        });
      } else {
        const sub = links.find((l) => /atom\+xml/.test(l.attrs.type || '') || l.attrs.rel === 'subsection');
        if (sub) out.folders.push({ title: title, url: resolveUrl(sub.attrs.href, baseUrl) });
      }
    }
    return out;
  }

  const join = (base, path) => String(base).replace(/\/+$/, '') + path;

  function jellyfin(json, base, key) {
    const k = encodeURIComponent(key);
    return ((json && json.Items) || []).map((x) => {
      const audio = x.Type === 'Audio';
      const book = x.Type === 'Book';
      const id = encodeURIComponent(x.Id);
      const container = String(x.Container || '').split(',')[0];
      return {
        remoteId: x.Id, shelf: audio ? 'music' : book ? '' : 'video', title: x.Name || '',
        series: x.SeriesName || '', season: numOf(x.ParentIndexNumber), index: numOf(x.IndexNumber),
        album: x.Album || '', artist: (x.Artists || []).join(', '), year: yearOf(x.ProductionYear),
        ext: book ? String(x.Path || '').split('.').pop().toLowerCase() : container || (audio ? 'mp3' : 'mp4'),
        url: book ? join(base, '/Items/' + id + '/Download?api_key=' + k)
          : join(base, (audio ? '/Audio/' : '/Videos/') + id + '/stream?static=true&api_key=' + k),
        coverUrl: x.ImageTags && x.ImageTags.Primary ? join(base, '/Items/' + id + '/Images/Primary?maxWidth=300&api_key=' + k) : '',
      };
    });
  }

  function plex(json, base, token) {
    const t = 'X-Plex-Token=' + encodeURIComponent(token);
    const url = (p) => (p && p[0] === '/' ? join(base, p + (p.indexOf('?') === -1 ? '?' : '&') + t) : '');
    return (((json && json.MediaContainer) || {}).Metadata || []).map((x) => {
      const media = x.Media && x.Media[0];
      const part = media && media.Part && media.Part[0];
      const audio = x.type === 'track';
      const episode = x.type === 'episode';
      return {
        remoteId: String(x.ratingKey), shelf: audio ? 'music' : 'video', title: x.title || '',
        series: episode ? x.grandparentTitle || '' : '', season: episode ? numOf(x.parentIndex) : null,
        index: numOf(x.index), album: audio ? x.parentTitle || '' : '', artist: audio ? x.grandparentTitle || '' : '',
        year: yearOf(x.year), ext: (media && media.container) || '', url: url(part && part.key), coverUrl: url(x.thumb),
      };
    }).filter((x) => x.url);
  }

  function audiobookshelf(json, base, token) {
    const t = 'token=' + encodeURIComponent(token);
    const out = [];
    for (const x of (json && (json.results || json.libraryItems)) || []) {
      const md = (x.media && x.media.metadata) || {};
      const id = encodeURIComponent(x.id);
      const ebook = x.media && x.media.ebookFile;
      const common = {
        title: md.title || '', author: md.authorName || '', series: String(md.seriesName || '').replace(/\s*#[\d.]+.*$/, ''),
        index: numOf((/#([\d.]+)/.exec(md.seriesName || '') || [])[1]), year: yearOf(md.publishedYear),
        coverUrl: join(base, '/api/items/' + id + '/cover?width=300&' + t),
      };
      if (ebook) out.push(Object.assign({}, common, { remoteId: x.id + ':ebook', shelf: 'books', ext: ebook.ebookFormat || 'epub', url: join(base, '/api/items/' + id + '/ebook?' + t) }));
      for (const f of (x.media && x.media.audioFiles) || []) {
        out.push(Object.assign({}, common, {
          remoteId: x.id + ':' + f.ino, shelf: 'music', album: md.title || '', artist: md.authorName || '', index: numOf(f.index), series: '',
          title: (f.metadata && f.metadata.filename) || md.title || '',
          ext: String((f.metadata && f.metadata.ext) || '.mp3').replace('.', ''),
          url: join(base, '/api/items/' + id + '/file/' + encodeURIComponent(f.ino) + '?' + t),
        }));
      }
    }
    return out;
  }

  const api = { parseXml, opf, calibre, comicInfo, fb2, nfo, itunes, matchByPath, opds, jellyfin, plex, audiobookshelf, resolveUrl, extForType };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftLibImports = api;
})(typeof window !== 'undefined' ? window : globalThis);
