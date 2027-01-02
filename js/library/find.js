/* "Find artwork": search art sources, take a picture from a drop, a paste or an address, and go through
   items that have no cover. Nothing is sent anywhere until the person presses a button, and nothing is
   applied until they pick it. */
(function (root) {
  'use strict';

  const https = (u) => String(u || '').replace(/^http:\/\//i, 'https://');
  const join = (...parts) => parts.map((p) => String(p || '').trim()).filter(Boolean).join(' ');

  function isbnClean(s) {
    const t = String(s || '').toUpperCase().replace(/[^0-9X]/g, '');
    if (/^\d{9}[\dX]$/.test(t)) return [...t].reduce((n, c, i) => n + (c === 'X' ? 10 : Number(c)) * (10 - i), 0) % 11 === 0 ? t : '';
    if (/^97[89]\d{10}$/.test(t)) return [...t].reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0) % 10 === 0 ? t : '';
    return '';
  }

  /* What to search for, from what is known about an item. Every field can be edited before searching. */
  function queryFor(item) {
    const music = item.shelf === 'music';
    let title = music ? item.album || item.title : (item.shelf !== 'books' && item.series) || item.title;
    /* A periodical is found by its issue first; looser searches drop the number again. */
    if (!music && item.shelf !== 'books' && item.shelf !== 'video' && item.series) {
      const issue = item.index != null && item.index !== '' ? item.index : item.date;
      if (issue != null && issue !== '') title = item.series + ' ' + issue;
    }
    const who = music ? item.albumArtist || item.artist : item.author || item.artist;
    return { title: String(title || ''), who: String(who || ''), isbn: isbnClean(item.isbn), year: String(item.year || '') };
  }

  const tidy = (s) => String(s || '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—:,.#]+|[\s\-–—:,.#]+$/g, '');
  const MONTHS = /\b(january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|autumn|fall|winter)(?=[ ,.-]*(19|20)\d\d)/gi;

  /* The words to try, closest first. Each later one is looser, for odd and obscure items. */
  function variants(q) {
    const out = [{ ...q }], seen = new Set([(q.title + '|' + q.who).toLowerCase()]);
    const add = (title, who) => {
      const t = tidy(title), key = (t + '|' + who).toLowerCase();
      if (!t || seen.has(key)) return;
      seen.add(key);
      out.push({ title: t, who, isbn: '', year: q.year });
    };
    const bare = tidy(String(q.title || '').replace(/[([{][^)\]}]*[)\]}]/g, ' ').replace(/\b(scan(ned)?|ocr|retail|repack|c2c)\b/gi, ' '));
    add(bare, q.who);
    const main = tidy(bare.split(/\s[-–—]\s|:\s/)[0]);
    add(main, q.who);
    const noIssue = tidy(main.replace(/(\b(issue|no|nr|vol|volume|v)\b\.?\s*|#\s*)\d+/gi, ' ')
      .replace(MONTHS, ' ').replace(/\b(19|20)\d\d([-. ]\d\d){0,2}\b/g, ' ').replace(/\s\d{1,4}\s*$/, ' '));
    add(noIssue, q.who);
    if (q.who) { add(bare, ''); add(noIssue, ''); }
    return out;
  }

  /* Both printed forms of an ISBN: covers are sometimes filed under only one. */
  function isbnForms(isbn) {
    const t = isbnClean(isbn);
    if (!t) return [];
    if (t.length === 10) {
      const core = '978' + t.slice(0, 9);
      const sum = [...core].reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0);
      return [core + ((10 - sum % 10) % 10), t];
    }
    if (!t.startsWith('978')) return [t];
    const core = t.slice(3, 12);
    const check = (11 - [...core].reduce((n, c, i) => n + Number(c) * (10 - i), 0) % 11) % 11;
    return [t, core + (check === 10 ? 'X' : check)];
  }

  /* How many of the wanted words a result's label holds, 0 to 1. */
  const wordsOf = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  /* Share of the words that name the book. Series and filler words (complete, manual, user, guide, the…) are on
     almost every cover of a series, so a missing one does not lower the match: "GoPro The Complete Manual" is a
     100% match for "The Complete GoPro User Manual". Only when every wanted word is a series word do they count. */
  const SERIES = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'for', 'in', 'on', 'to', 'with', 'by', 'your', 'you',
    'complete', 'manual', 'manuals', 'user', 'users', 'guide', 'guides', 'guidebook', 'handbook', 'ultimate', 'essential', 'essentials',
    'edition', 'beginners', 'beginner', 'book', 'books', 'magazine', 'bible', 'tips', 'tricks', 'tutorial', 'tutorials', 'series', 'official', 'step', 'by', 'made', 'easy']);
  function score(q, label) {
    const all = wordsOf(join(q.title, q.who)), have = new Set(wordsOf(label));
    const key = all.filter((w) => !SERIES.has(w));
    const want = key.length ? key : all;
    return want.length ? want.filter((w) => have.has(w)).length / want.length : 0;
  }

  /* For ordering: the same share of wanted words, lowered a little for each extra word the result's name carries,
     so "Lightroom Complete Manual" comes before "Lightroom Classic 2026 User Guide: The Complete Step-by-Step…". */
  const FILLER = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'for', 'in', 'on', 'to', 'with', 'by']);
  function rank(q, label) {
    const want = new Set(wordsOf(join(q.title, q.who)));
    const have = wordsOf(label).filter((w) => !FILLER.has(w) && !/^\d{4}$/.test(w));
    if (!want.size || !have.length) return 0;
    const found = have.filter((w) => want.has(w)).length;
    return score(q, label) * (0.6 + 0.4 * Math.min(1, found / have.length));
  }

  /* Certain enough to pick without asking: the same ISBN, or title, author or artist and year all agree.
     Anything less is left for the person. */
  const EDITIONS = /[([][^)\]]*\b(remaster(ed)?|deluxe|expanded|edition|anniversary)\b[^)\]]*[)\]]/gi;
  const sameName = (s) => wordsOf(String(s || '').replace(EDITIONS, ' ')).join(' ');
  const samePerson = (s) => wordsOf(s).sort().join(' ');
  function sameWork(q, r) {
    if (r.isbn) return isbnForms(q.isbn).includes(r.isbn);
    return !!(sameName(q.title) && samePerson(q.who) && q.year && r.year) && String(q.year) === String(r.year) &&
      sameName(q.title) === sameName(r.name) && samePerson(q.who) === samePerson(r.by);
  }
  const yearOf = (s) => (/^\d{4}/.exec(String(s || '')) || [''])[0];

  /* ---------- each source: the address to ask, and how to read the answer ---------- */
  function itunesUrl(q, shelf) {
    const media = shelf === 'music' ? 'media=music&entity=album' : shelf === 'video' ? 'media=movie' : 'media=ebook';
    return 'https://itunes.apple.com/search?limit=12&' + media + '&term=' + encodeURIComponent(join(q.who, q.title));
  }
  const itunesResults = (d) => ((d && d.results) || []).filter((r) => r.artworkUrl100).map((r) => {
    const name = r.collectionName || r.trackName || '';
    return {
      thumb: https(r.artworkUrl100).replace(/\/\d+x\d+bb\./, '/200x200bb.'),
      image: https(r.artworkUrl100).replace(/\/\d+x\d+bb\./, '/1200x1200bb.'),
      type: r.kind === 'feature-movie' ? 'movie' : r.kind || (r.collectionType || r.wrapperType || '').toLowerCase(),
      label: join(name, r.artistName ? '· ' + r.artistName : ''), credit: 'iTunes artwork for ' + name,
      name, by: r.artistName || '', year: yearOf(r.releaseDate),
    };
  });

  const googleBooksUrl = (q, key) => 'https://www.googleapis.com/books/v1/volumes?maxResults=20&q=' + encodeURIComponent(
    q.isbn ? 'isbn:' + q.isbn : join(q.title && 'intitle:' + q.title, q.who && 'inauthor:' + q.who)) + (key ? '&key=' + encodeURIComponent(key) : '');
  const googleBooksResults = (d) => ((d && d.items) || []).map((v) => v.volumeInfo || {}).filter((v) => v.imageLinks && v.imageLinks.thumbnail).map((v) => {
    const url = https(v.imageLinks.thumbnail).replace('&edge=curl', '');
    return { thumb: url, image: url, type: String(v.printType || 'book').toLowerCase(), label: join(v.title, v.authors ? '· ' + v.authors[0] : ''), credit: 'Google Books cover of ' + v.title,
      name: v.title || '', by: (v.authors || [])[0] || '', year: yearOf(v.publishedDate) };
  });

  const isbnCover = (isbn) => {
    const url = 'https://covers.openlibrary.org/b/isbn/' + isbn + '-L.jpg?default=false';
    return { thumb: url, image: url, type: 'book', optional: true, isbn, label: 'ISBN ' + isbn, credit: 'Open Library cover for ISBN ' + isbn };
  };

  const discogsUrl = (q, token) => 'https://api.discogs.com/database/search?type=release&per_page=12&' +
    (q.who && q.title ? 'artist=' + encodeURIComponent(q.who) + '&release_title=' + encodeURIComponent(q.title) : 'q=' + encodeURIComponent(join(q.who, q.title))) +
    '&token=' + encodeURIComponent(token);
  const discogsResults = (d) => ((d && d.results) || []).filter((r) => /^https?:/.test(r.cover_image || '') && !/spacer\.gif/.test(r.cover_image)).map((r) => ({
    thumb: https(r.thumb || r.cover_image), image: https(r.cover_image),
    type: [].concat(r.format || 'release')[0], label: join(r.title, r.year ? '(' + r.year + ')' : '', r.country), credit: 'Discogs release ' + r.id,
    /* Discogs titles read "Artist - Album", with "(2)" after a name several artists share. */
    name: String(r.title || '').split(' - ').slice(1).join(' - '), by: String(r.title || '').split(' - ')[0].replace(/\s\(\d+\)$/, ''), year: yearOf(r.year),
  }));

  const tmdbUrl = (q, key) => 'https://api.themoviedb.org/3/search/multi?api_key=' + encodeURIComponent(key) + '&query=' + encodeURIComponent(q.title);
  const tmdbResults = (d) => ((d && d.results) || []).filter((r) => r.poster_path).slice(0, 12).map((r) => {
    const name = r.title || r.name || '';
    return {
      thumb: 'https://image.tmdb.org/t/p/w185' + r.poster_path, image: 'https://image.tmdb.org/t/p/w780' + r.poster_path,
      type: r.media_type || 'poster', label: join(name, (r.release_date || r.first_air_date || '').slice(0, 4)), credit: 'TMDB poster for ' + name,
    };
  });

  /* Internet Archive: scanned magazines, manuals, fanzines, catalogues, software, audio. Every kind of
     item is searched unless the person narrows it to one type or collection. */
  function archiveUrl(q, only) {
    const words = '(' + wordsOf(join(q.title, q.who)).join(' ') + ')';
    const type = /^[a-z]+$/.test((only && only.type) || '') ? only.type : '';
    const collection = String((only && only.collection) || '').trim().replace(/[^\w.-]/g, '');
    return 'https://archive.org/advancedsearch.php?fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&fl[]=mediatype&rows=30&output=json&q=' +
      encodeURIComponent(words + (type ? ' AND mediatype:' + type : ' AND NOT mediatype:collection') + (collection ? ' AND collection:' + collection : ''));
  }
  const archiveResults = (d) => ((d && d.response && d.response.docs) || []).filter((r) => /^[\w.-]+$/.test(r.identifier || '')).map((r) => {
    const thumb = 'https://archive.org/services/img/' + r.identifier;
    const name = [].concat(r.title || r.identifier)[0];
    const type = String([].concat(r.mediatype || 'item')[0]);
    return {
      thumb, type,
      /* Scanned texts have a larger cover page; other kinds only have the thumbnail. */
      image: type === 'texts' ? 'https://archive.org/download/' + r.identifier + '/page/cover_w600.jpg' : thumb,
      label: join(name, r.creator ? '· ' + [].concat(r.creator)[0] : '', r.year ? '(' + r.year + ')' : ''),
      credit: 'Internet Archive: https://archive.org/details/' + r.identifier,
    };
  });

  const wikimediaUrl = (q) => 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=12' +
    '&prop=imageinfo&iiprop=url%7Cmime%7Cextmetadata&iiurlwidth=1200&gsrsearch=' + encodeURIComponent(join(q.title, q.who));
  const plain = (html) => String(html || '').replace(/<[^>]*>/g, '').trim();
  const wikimediaResults = (d) => Object.values((d && d.query && d.query.pages) || {}).sort((a, b) => a.index - b.index).map((p) => {
    const i = (p.imageinfo || [])[0];
    if (!i || !/^image\/(jpeg|png|webp|gif)$/.test(i.mime) || !i.thumburl) return null;
    const meta = i.extmetadata || {};
    const name = String(p.title || '').replace(/^File:/, '').replace(/\.\w+$/, '');
    return {
      thumb: i.thumburl, image: i.thumburl, type: 'image file', label: name,
      credit: [name, plain(meta.Artist && meta.Artist.value), plain(meta.LicenseShortName && meta.LicenseShortName.value), i.descriptionurl].filter(Boolean).join(' · '),
    };
  }).filter(Boolean);

  /* Real spines and real full wraps (flat dust-jacket scans: back flap, back, spine, front, front flap) from the
     Wikimedia Commons categories that hold them, with each picture's size, shape and licence. A wrap is far wider
     than tall, a spine far taller than wide; those come first. When the search engine is busy, the categories are
     listed instead and kept by the words. */
  const SHAPE_CATS = { spine: ['Book_spines', 'Leather_spines_(bookbinding)', 'Spines_of_hardcovers_(bookbinding)', 'Spines_of_paperbacks_(bookbinding)'], wrap: ['Dust_jackets', 'Portrait_photographs_on_dust_jackets'] };
  const shapeOf = (w, h) => (!w || !h ? '' : w > 1.8 * h ? 'full wrap' : h > 2.8 * w ? 'spine' : '');
  const COMMONS = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*';
  const COMMONS_INFO = '&prop=imageinfo&iiprop=url%7Cmime%7Csize%7Cextmetadata&iiurlwidth=1200';
  const commonsShapeUrl = (q, kind) => COMMONS + '&generator=search&gsrnamespace=6&gsrlimit=20' + COMMONS_INFO + '&gsrsearch=' +
    encodeURIComponent(join(q.title, q.who, 'incategory:' + SHAPE_CATS[kind].map((c) => '"' + c + '"').join('|')));
  const commonsCategoryUrl = (cat) => COMMONS + '&generator=categorymembers&gcmtype=file&gcmlimit=200' + COMMONS_INFO + '&gcmtitle=Category:' + encodeURIComponent(cat);
  const isFree = (licence) => /public domain|^pd\b|cc0|no known copyright/i.test(licence || '');
  function commonsShapeResults(d, kind, words) {
    const want = (words || []).map((w) => w.toLowerCase());
    const out = Object.values((d && d.query && d.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0)).map((p) => {
      const i = (p.imageinfo || [])[0];
      if (!i || !/^image\/(jpeg|png|webp|gif|tiff)$/.test(i.mime) || !i.thumburl) return null;
      const meta = i.extmetadata || {}, licence = plain(meta.LicenseShortName && meta.LicenseShortName.value);
      const name = String(p.title || '').replace(/^File:/, '').replace(/\.\w+$/, '');
      if (want.length && !want.some((w) => name.toLowerCase().includes(w))) return null;
      const shape = shapeOf(i.width, i.height);
      return {
        thumb: i.thumburl, image: /\.(jpe?g|png|webp|gif)$/i.test(i.url) ? i.url : i.thumburl, label: name, width: i.width, height: i.height, shape, free: isFree(licence),
        type: (shape || (kind === 'wrap' ? 'jacket part' : 'spine photo')) + (isFree(licence) ? ' · free' : ''), wrap: shape === 'full wrap',
        credit: [name, plain(meta.Artist && meta.Artist.value), licence, i.width + '×' + i.height, i.descriptionurl].filter(Boolean).join(' · '),
      };
    }).filter(Boolean);
    const first = kind === 'wrap' ? 'full wrap' : 'spine';
    return out.sort((a, b) => (b.shape === first) - (a.shape === first));
  }

  /* Open-access museum artwork (public domain marked): the Art Institute of Chicago and the Cleveland Museum of Art (CC0). */
  const aicUrl = (q) => 'https://api.artic.edu/api/v1/artworks/search?limit=12&fields=id,title,image_id,is_public_domain,artist_title,date_display&q=' + encodeURIComponent(join(q.title, q.who));
  const aicResults = (d) => ((d && d.data) || []).filter((a) => /^[\w-]+$/.test(a.image_id || '')).map((a) => {
    const iiif = 'https://www.artic.edu/iiif/2/' + a.image_id + '/full/';
    return { thumb: iiif + '400,/0/default.jpg', image: iiif + '1686,/0/default.jpg', type: 'artwork' + (a.is_public_domain ? ' · free' : ''), free: !!a.is_public_domain,
      label: join(a.title, a.artist_title ? '· ' + a.artist_title : '', a.date_display ? '(' + a.date_display + ')' : ''),
      credit: ['Art Institute of Chicago', a.title, a.is_public_domain ? 'Public domain (CC0)' : 'In copyright: look only', 'https://www.artic.edu/artworks/' + a.id].join(' · ') };
  });
  const clevelandUrl = (q) => 'https://openaccess-api.clevelandart.org/api/artworks/?cc0=1&has_image=1&limit=12&q=' + encodeURIComponent(join(q.title, q.who));
  const clevelandResults = (d) => ((d && d.data) || []).map((x) => {
    const im = x.images || {}, web = im.web || {}, big = im.print || web;
    if (!/^https:\/\//.test(web.url || '')) return null;
    return { thumb: web.url, image: big.url || web.url, type: 'artwork · free', free: true, label: join(x.title, x.creation_date ? '(' + x.creation_date + ')' : ''),
      credit: ['Cleveland Museum of Art', x.title, 'CC0', x.url].filter(Boolean).join(' · ') };
  }).filter(Boolean);

  const locUrl = (q) => 'https://www.loc.gov/photos/?fo=json&c=12&q=' + encodeURIComponent(join(q.title, q.who));
  const locResults = (d) => ((d && d.results) || []).map((r) => {
    const urls = (r.image_url || []).map((u) => https(String(u).replace(/^\/\//, 'https://').split('#')[0]))
      .filter((u) => /^https:\/\/[^/]*loc\.gov\/.+\.(jpe?g|png|gif)$/i.test(u));
    const name = [].concat(r.title || 'Untitled')[0];
    const type = String([].concat(r.original_format || 'item')[0]);
    return urls.length ? { thumb: urls[0], image: urls[urls.length - 1], type, label: name, credit: 'Library of Congress (check rights): ' + https(r.url || r.id || '') } : null;
  }).filter(Boolean);

  const deezerResults = (d) => ((d && d.data) || []).filter((r) => /^https:\/\//.test(r.cover_xl || r.cover_big || '')).map((r) => ({
    thumb: r.cover_medium || r.cover_big || r.cover_xl, image: r.cover_xl || r.cover_big, type: r.record_type || 'album',
    label: join(r.title, r.artist ? '· ' + r.artist.name : ''), credit: 'Deezer artwork for ' + r.title,
  }));

  /* A person's own search site: an http(s) address with {q} where the words go. */
  function siteLink(site, text) {
    const url = String((site && site.url) || '').trim();
    if (!/^https?:\/\/[^\s]+$/i.test(url) || !url.includes('{q}')) return null;
    return [String(site.name || '').trim() || url.split('/')[2], url.split('{q}').join(encodeURIComponent(text))];
  }

  /* Searches a person opens in their own browser, then drags or pastes the picture back. */
  function linksFor(shelf, q, sites) {
    const text = join(q.who, q.title);
    const e = encodeURIComponent(text);
    const cover = encodeURIComponent(join(text, shelf === 'music' ? 'album cover' : shelf === 'video' ? 'poster' : 'cover'));
    const out = [
      ['Google Images', 'https://www.google.com/search?udm=2&q=' + cover],
      ['Bing Images', 'https://www.bing.com/images/search?q=' + cover],
      ['DuckDuckGo Images', 'https://duckduckgo.com/?iax=images&ia=images&q=' + cover],
    ];
    if (shelf === 'music') out.push(['Discogs', 'https://www.discogs.com/search/?type=release&q=' + e], ['Deezer', 'https://www.deezer.com/search/' + e + '/album'], ['fanart.tv', 'https://fanart.tv/?s=' + e + '&sect=2']);
    else if (shelf === 'video') out.push(['TMDB', 'https://www.themoviedb.org/search?query=' + e], ['fanart.tv', 'https://fanart.tv/?s=' + e + '&sect=2']);
    else out.push(['Open Library', 'https://openlibrary.org/search?q=' + e], ['AbeBooks', 'https://www.abebooks.com/servlet/SearchResults?kn=' + e]);
    if (shelf === 'comics') out.push(['Comic Vine', 'https://comicvine.gamespot.com/search/?q=' + e]);
    if (shelf !== 'music' && shelf !== 'video') out.push(
      ['NYPL book jackets', 'https://digitalcollections.nypl.org/search/index?utf8=%E2%9C%93&keywords=' + encodeURIComponent(join(text, 'book jacket'))],
      ['Facsimile Dust Jackets', 'https://www.facsimiledustjackets.com/search?q=' + e],
      ['Wikimedia Commons', 'https://commons.wikimedia.org/w/index.php?title=Special:MediaSearch&type=image&search=' + e],
      ['The Met', 'https://www.metmuseum.org/art/collection/search?showOnly=openAccess&q=' + e],
      ['Pocketmags', 'https://www.pocketmags.com/search?q=' + e], ['DiscountMags', 'https://www.discountmags.com/search?xSearch=' + e], ['Magzter', 'https://www.magzter.com/search/' + e],
      ['OverDrive / Libby', 'https://www.overdrive.com/search?q=' + e], ['OverDrive magazines', 'https://www.overdrive.com/search?q=' + e + '&f-formatClassification=Magazine'],
      ['Libby', 'https://libbyapp.com/search/library?query=' + e], ['Walmart', 'https://www.walmart.com/search?q=' + e],
      ['PCL Publications store', 'https://pclpublications.com/store/'], ['Pocketmags · Papercut', 'https://www.pocketmags.com/publisher/papercut-ltd'], ['Magzter · Papercut', 'https://www.magzter.com/publishers/Papercut-Ltd']);
    out.push(['Internet Archive', 'https://archive.org/search?query=' + e], ['eBay', 'https://www.ebay.com/sch/i.html?_nkw=' + e], ['WorldCat', 'https://search.worldcat.org/search?q=' + e]);
    for (const site of sites || []) { const link = siteLink(site, text); if (link) out.push(link); }
    return out;
  }

  /* The picture's address in something dragged or pasted from another tab. */
  function droppedAddress(uriList, html, text) {
    const img = /<img\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/i.exec(html || '');
    const first = (s) => String(s || '').split(/\r?\n/).map((x) => x.trim()).find((x) => /^https?:\/\/\S+$/i.test(x)) || '';
    return first(img && img[1].replace(/&amp;/g, '&')) || first(uriList) || first(text);
  }

  /* CoverFind's answer: every site's candidates, already merged and de-duplicated. */
  const CF_NAMES = { pcl: 'Papercut / PCL (via CoverFind)', pocketmags: 'Pocketmags (via CoverFind)', barnesnoble: 'Barnes & Noble (via CoverFind)', bn: 'Barnes & Noble (via CoverFind)', overdrive: 'OverDrive / Libby (via CoverFind)',
    amazon: 'Amazon (via CoverFind)', googlebooks: 'Google Books (via CoverFind)', openlibrary: 'Open Library (via CoverFind)', archive: 'Internet Archive (via CoverFind)', itunes: 'iTunes (via CoverFind)',
    commons: 'Wikimedia Commons (via CoverFind)', aic: 'Art Institute (via CoverFind)', cleveland: 'Cleveland Museum (via CoverFind)', met: 'The Met (via CoverFind)', musicbrainz: 'MusicBrainz (via CoverFind)', deezer: 'Deezer (via CoverFind)' };
  const coverfindResults = (d) => ((d && d.results) || []).filter((r) => r.big || r.cover).map((r) => ({
    thumb: r.cover || r.big, image: r.big || r.cover, type: r.artworkType || r.binding || 'cover',
    label: join(r.title, (r.authors || []).length ? '· ' + r.authors.join(', ') : '', r.year ? '(' + r.year + ')' : ''),
    credit: 'CoverFind · ' + [].concat(r.sources || r.source || []).join('+') + ': ' + (r.page || r.big || r.cover),
    group: CF_NAMES[[].concat(r.sources || r.source || [])[0]] || '',   // shown under its real source, e.g. Papercut / PCL
  }));

  const model = { isbnClean, isbnForms, queryFor, variants, score, rank, coverfindResults, sameWork, itunesUrl, itunesResults, googleBooksUrl, googleBooksResults, isbnCover, discogsUrl, discogsResults, tmdbUrl, tmdbResults,
    archiveUrl, archiveResults, wikimediaUrl, wikimediaResults, SHAPE_CATS, shapeOf, commonsShapeUrl, commonsCategoryUrl, commonsShapeResults, aicUrl, aicResults, clevelandUrl, clevelandResults, locUrl, locResults, deezerResults, siteLink, linksFor, droppedAddress };
  if (typeof module !== 'undefined' && module.exports) module.exports = model;
  root.FileCraftFindModel = model;
  if (typeof document === 'undefined') return;

  /* ---------- UI ---------- */
  const KEYS = { discogs: 'fc.discogsToken.v1', tmdb: 'fc.tmdbKey.v1', google: 'fc.googleBooksKey.v1', coverfind: 'fc.coverfindUrl.v1' }; // the Discogs token is shared with the tag editor
  const SITES = 'fc.artSites.v1';
  const stored = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const store = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* ignore */ } };
  const mySites = () => { try { const a = JSON.parse(stored(SITES) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };

  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v != null && v !== false) n.setAttribute(k, v === true ? '' : v);
    }
    n.append(...kids.filter((x) => x != null && x !== false));
    return n;
  }
  const button = (label, fn, cls) => el('button', { type: 'button', class: 'btn sm' + (cls ? ' ' + cls : ''), text: label, onclick: fn });
  const outLink = (label, href) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text: label });

  /* CoverFind: your own search tool (fdcraft/tools/coverfind-server.js), which asks every site at once.
     It answers any page, so FileCraft uses it straight from GitHub Pages too while it runs. */
  const coverfindBase = () => (stored(KEYS.coverfind) || 'http://localhost:8737').replace(/\/+$/, '');
  let coverfindCheck = null, coverfindAt = '';
  function coverfindUp() {
    if (!coverfindCheck || coverfindAt !== coverfindBase()) {
      coverfindAt = coverfindBase();
      const ctrl = new AbortController(); setTimeout(() => ctrl.abort(), 3000);
      coverfindCheck = fetch(coverfindAt + '/health', { signal: ctrl.signal }).then((r) => r.ok).catch(() => false);
    }
    return coverfindCheck;
  }

  /* The FileCraft server on this computer can fetch pictures a web page may not read. */
  let serverCheck = null;
  function localServer() {
    if (!serverCheck) serverCheck = !/^(localhost|127\.|\[::1\])/.test(location.hostname) ? Promise.resolve(false)
      : fetch('/api/health').then((r) => r.json()).then((d) => d.app === 'filecraft').catch(() => false);
    return serverCheck;
  }
  async function relay(path, payload) {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FileCraft-Library': '1' }, body: JSON.stringify(payload) });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(res.status === 404 && !body.error ? 'This FileCraft server is older; restart it to use this.' : body.error || 'The local server could not fetch that.');
    }
    return res;
  }

  async function fetchPicture(url) {
    let blob = null, why = '';
    try {
      const res = await fetch(url, { referrerPolicy: 'no-referrer' });
      if (res.ok) blob = await res.blob();
      else why = 'it answered with HTTP ' + res.status;
    } catch (e) { why = 'the site does not let a web page read it'; }
    if (!blob && /^https?:/i.test(url) && await localServer()) blob = await (await relay('/api/art-image', { url })).blob();
    if (!blob) throw new Error('The picture could not be fetched (' + why + '). Open it, copy the image, then paste it here; or save it and drop the file.');
    if (blob.type && !/^image\//.test(blob.type)) throw new Error('That address is not a picture.');
    return blob;
  }

  async function fetchJson(url) {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, referrerPolicy: 'no-referrer' });
    const host = new URL(url).host;
    if (res.status === 401) throw new Error(host + ' refused the key. Check it under “Your own keys”.');
    const hint = host === 'www.googleapis.com' ? ' Your own free key under “Your own keys” usually helps.' : '';
    if (res.status === 429) throw Object.assign(new Error(host + ' is limiting searches right now (HTTP 429).' + hint), { busy: true });
    if (!res.ok) throw Object.assign(new Error(host + ' answered with HTTP ' + res.status + '.'), { busy: res.status === 503 });
    return res.json();
  }

  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  /* One request a second at most per source, however many searches are running; one more try after
     a "too busy" answer. */
  const nextAt = new Map();
  async function politely(id, run) {
    for (let attempt = 0; ; attempt++) {
      const at = Math.max(Date.now(), nextAt.get(id) || 0);
      nextAt.set(id, at + 1100);
      await pause(at - Date.now());
      try { return await run(); } catch (e) {
        if (attempt || !(e && (e.busy || /\b(429|503)\b|busy|limit/i.test(e.message)))) throw e;
        await pause(2500);
      }
    }
  }

  function sourcesFor(item, server, archiveOnly) {
    const shelf = item.shelf;
    const book = shelf !== 'music' && shelf !== 'video';
    const own = (root.FileCraftArt.finders ? root.FileCraftArt.finders(item) : []);
    const out = [];
    /* Every site is ticked, except Google Books and Amazon (slow, and rarely the right edition): tick them when needed. */
    const add = (id, label, run) => out.push({ id, label, run, on: !/^(google|amazon|page-amazon.*|page-google-books.*)$/.test(id) });
    for (const f of own) {
      /* Cover Art Archive, Open Library and Openverse come from the case view; they follow the edited words. */
      const id = /Cover Art/.test(f.label) ? 'caa' : /Open Library/.test(f.label) ? 'openlibrary' : 'openverse';
      add(id, f.label.replace(/ \(.*/, ''), async (q) => {
        const as = shelf === 'music' ? { ...item, album: q.title, title: q.title, artist: q.who, albumArtist: q.who } : { ...item, title: q.title, series: q.title, author: q.who };
        const type = { caa: 'album art', openlibrary: 'book', openverse: 'image' }[id];
        const hits = (await root.FileCraftArt.finders(as).find((x) => x.label === f.label).run()).map((r) => ({ type, ...r }));
        return id === 'openlibrary' ? [...isbnForms(q.isbn).map(isbnCover), ...hits] : hits;
      }, id !== 'openverse');
    }
    add('itunes', 'iTunes', async (q) => itunesResults(await fetchJson(itunesUrl(q, shelf))));
    if (book) add('google', 'Google Books', async (q) => googleBooksResults(await fetchJson(googleBooksUrl(q, stored(KEYS.google)))));
    add('archive', 'Internet Archive', async (q) => archiveResults(await fetchJson(archiveUrl(q, archiveOnly()))), book);
    add('wikimedia', 'Wikimedia Commons', async (q) => wikimediaResults(await fetchJson(wikimediaUrl(q))), book);
    /* Real spines and full wraps: search the Commons categories; if search is busy or finds nothing, list them and keep what has the words. */
    const shaped = (kind) => async (q) => {
      let hits = [];
      try { const d = await fetchJson(commonsShapeUrl(q, kind)); if (!d.error) hits = commonsShapeResults(d, kind); } catch (e) { if (!(e && e.busy)) throw e; }
      const words = wordsOf(join(q.title, q.who)).filter((w) => w.length > 2);
      for (const cat of hits.length || !words.length ? [] : SHAPE_CATS[kind]) hits.push(...commonsShapeResults(await fetchJson(commonsCategoryUrl(cat)), kind, words));
      return hits;
    };
    add('spines', 'Real spines (Commons)', shaped('spine'), book);
    add('wraps', 'Full wraps: dust jackets (Commons)', shaped('wrap'), book);
    add('aic', 'Art Institute of Chicago', async (q) => aicResults(await fetchJson(aicUrl(q))), false);
    add('cleveland', 'Cleveland Museum of Art', async (q) => clevelandResults(await fetchJson(clevelandUrl(q))), false);
    add('loc', 'Library of Congress', async (q) => locResults(await fetchJson(locUrl(q))), shelf === 'magazines' || shelf === 'newspapers');
    /* Shops and library catalogues: magazines (Papercut's Complete Manuals, Pocketmags) and book shops, for every kind of item,
       since bundles often sell books as magazines. Papercut's store answers the page itself; the others need FileCraft's server. */
    const coverfind = (kind) => async (q) => {
      const base = coverfindBase(), words = join(q.title, q.who) || q.isbn;
      let d;
      /* Same settings as CoverFind’s own page: Amazon and Google Books left out unless ticked here, 50%+ accuracy. */
      const skip = ['amazon', 'google'].filter((id) => { const e = out.find((x) => x.id === id); return !(e && e.box ? e.box.checked : e && e.on); }).map((id) => id === 'google' ? 'googlebooks' : id).join(',');
      try { d = await (await fetch(base + '/find?kind=' + kind + '&limit=10&skip=' + skip + '&acc=0.5&q=' + encodeURIComponent(words))).json(); }
      catch (e) { coverfindCheck = null; throw new Error('is not running at ' + base + '. Start it in fdcraft/tools with: node coverfind-server.js (or set its address under “Your own keys”).'); }
      return coverfindResults(d);
    };
    add('coverfind', 'CoverFind (your search, every site)', coverfind('all'));
    add('coverfind-art', 'CoverFind artwork (Art Institute, Cleveland, The Met, Commons)', coverfind('art'));
    add('coverfind-spine', 'CoverFind real spines', coverfind('spine'));
    add('coverfind-jacket', 'CoverFind full wraps', coverfind('jacket'));
    add('met', 'The Met (open access)', async (q) => {
      const s = await fetchJson('https://collectionapi.metmuseum.org/public/collection/v1.1/search?hasImages=true&q=' + encodeURIComponent(join(q.title, q.who)));
      const objs = await Promise.all(((s && s.objectIDs) || []).slice(0, 16).map((id) => fetchJson('https://collectionapi.metmuseum.org/public/collection/v1/objects/' + id).catch(() => null)));
      return objs.filter((o) => o && o.isPublicDomain && o.primaryImageSmall).slice(0, 8).map((o) => ({ thumb: o.primaryImageSmall, image: o.primaryImage || o.primaryImageSmall, type: 'artwork',
        label: join(o.title, o.artistDisplayName ? '· ' + o.artistDisplayName : '', o.objectDate ? '(' + o.objectDate + ')' : ''), credit: 'The Met (public domain): ' + (o.objectURL || '') }));
    });
    const Shops = root.FileCraftShops;
    if (Shops) for (const [id, e] of Object.entries(Shops.ENGINES)) add(id, e.name, async (q) => {
      const words = join(q.title, q.who) || q.isbn;
      const kind = shelf === 'magazines' ? 'magazine' : 'book';
      if (e.direct) return Shops.read(id, await fetchJson(e.url(words)), words, 12);
      if (!server && await coverfindUp()) return []; // CoverFind asks this shop for you
      if (!server) throw new Error('needs FileCraft’s server (or your CoverFind search running) on this computer (this shop does not answer web pages). Start it with: npm run library (then open FileCraft from the address it shows).');
      return (await (await relay('/api/art-shop', { engine: id, q: words, kind })).json()).results;
    });
    /* Every place in the links below is a ticked engine too: FileCraft's page reader lists the pictures on its results page.
       Sites that refuse robots or need scripts just report it; the rest of the search goes on. */
    const engined = new Set(['Internet Archive', 'Open Library', 'Wikimedia Commons', 'The Met', 'Pocketmags', 'OverDrive / Libby', 'OverDrive magazines', 'Pocketmags · Papercut', 'Deezer', 'TMDB']);
    const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    /* Without the server: one line per search for all results-page sites, not one each. */
    for (const [name] of linksFor(shelf, { title: 'x', who: '' }, mySites())) {
      if (engined.has(name)) continue;
      add('page-' + slug(name), name + ' (results page)', async (q) => {
        if (!server) {
          return [];   // no FileCraft server here (Pages, .8/.41): skipped quietly; the tick’s hover tip says why
        }
        const link = linksFor(shelf, q, mySites()).find(([n]) => n === name);
        if (!link) return [];
        const data = await (await relay('/api/art-page', { url: link[1] })).json();
        return (data.images || []).filter((i) => !/(sprite|logo|icon|pixel|spacer|badge|avatar|\.svg)(\b|$)/i.test(i.url)).slice(0, 24)
          .map((i) => ({ thumb: i.url, image: i.url, type: 'page picture', label: i.alt || name, credit: name + ': ' + link[1] }));
      });
    }
    if (shelf === 'music' && server) add('deezer', 'Deezer', async (q) => deezerResults(await (await relay('/api/art-deezer', { q: join(q.who, q.title) })).json()));
    if (shelf === 'music' && stored(KEYS.discogs)) add('discogs', 'Discogs', async (q) => discogsResults(await fetchJson(discogsUrl(q, stored(KEYS.discogs)))));
    if (shelf === 'video' && stored(KEYS.tmdb)) add('tmdb', 'TMDB', async (q) => tmdbResults(await fetchJson(tmdbUrl(q, stored(KEYS.tmdb)))));
    return out;
  }

  /* options: { item, target(): face, use(blob, credit): Promise, say(text) } */
  function panel(options) {
    const { item, say } = options;
    const start = queryFor(item);
    const inputs = {};
    const field = (name, label, value) => el('label', {}, label, inputs[name] = el('input', { type: 'text', value }));
    const query = () => ({ title: inputs.title.value.trim(), who: inputs.who.value.trim(), isbn: isbnClean(inputs.isbn && inputs.isbn.value), year: start.year });
    const book = item.shelf !== 'music' && item.shelf !== 'video';
    const guard = async (fn) => { try { await fn(); } catch (e) { say((e && e.message) || String(e)); } };

    async function apply(blob, credit, meta) {
      const where = options.target();
      let size = '';
      try { const bmp = await createImageBitmap(blob); size = ' (' + bmp.width + '×' + bmp.height + ')'; bmp.close(); } catch (e) { /* set() reports a bad picture */ }
      await options.use(blob, credit, meta);
      say('Used as the ' + (meta && meta.wrap && options.wrap ? 'whole wrap: back, spine and front' : where) + size + '. ' + credit);
    }
    const fromAddress = (url, credit) => guard(async () => { say('Fetching the picture…'); await apply(await fetchPicture(url), credit || url, { source: 'found', link: url }); });

    const results = el('div', { class: 'lib-results' });
    const problems = el('ul', { class: 'lib-problems' });
    const picks = el('div', { class: 'lib-picks' });
    const everyWording = el('input', { type: 'checkbox' });
    const archiveType = el('select', {}, ...[['', 'All types'], ['texts', 'Texts (books, magazines, manuals)'], ['image', 'Images'], ['audio', 'Audio'], ['movies', 'Video'], ['software', 'Software']]
      .map(([value, text]) => el('option', { value, text })));
    const archiveCollection = el('input', { type: 'text', placeholder: 'e.g. computermagazines' });

    /* Filters only hide what the person asks to hide; everything found starts visible. */
    const bySource = el('select', { onchange: () => filter() });
    const byType = el('select', { onchange: () => filter() });
    const fullOnly = el('input', { type: 'checkbox', onchange: () => filter() });
    /* One list, best first (the default), or a box per site. */
    const ALL = 'All results, best match first';
    const grouped = el('input', { type: 'checkbox', onchange: () => { try { localStorage.setItem('fc-find-grouped', grouped.checked ? '1' : ''); } catch (e) { /* fine */ }
      const tiles = [...results.querySelectorAll('.lib-thumb')]; results.replaceChildren(); for (const t of tiles) place(t.dataset.source, t); count(); } });
    try { grouped.checked = localStorage.getItem('fc-find-grouped') === '1'; } catch (e) { /* default: one list */ }
    const accuracy = el('select', { title: 'Hide results that hold fewer of your words', onchange: () => filter() },
      ...[['0', 'Any'], ['0.5', '50%+ (drop weak)'], ['0.8', '80%+'], ['1', '100%']].map(([value, text]) => el('option', { value, text, selected: value === '0.5' })));   // 0.5+ by default, as in CoverFind
    const filters = el('div', { class: 'lib-filters', hidden: true }, el('label', {}, 'Source', bySource), el('label', {}, 'Type', byType), el('label', {}, 'Accuracy', accuracy),
      el('label', { class: 'lib-check' }, fullOnly, 'Only results holding every word'),
      el('label', { class: 'lib-check', title: 'Off: every picture in one list, best match first, its site written on it. On: a box per site.' }, grouped, 'Group by site'));
    function choices(select, values) {
      const was = select.value;
      select.replaceChildren(el('option', { value: '', text: 'All' }), ...[...values].map(([v, n]) => el('option', { value: v, text: v + ' (' + n + ')' })));
      select.value = values.has(was) ? was : '';
    }
    function filter() {
      for (const group of results.children) {
        let seen = 0;
        for (const t of group.lastChild.children) {
          t.hidden = (bySource.value && t.dataset.source !== bySource.value) || (byType.value && t.dataset.type !== byType.value) || (fullOnly.checked && Number(t.dataset.match) < 1) || Number(t.dataset.match) < Number(accuracy.value);
          if (!t.hidden) seen++;
        }
        group.hidden = !seen;
      }
    }
    function count() {
      const sourceCounts = new Map(), typeCounts = new Map();
      for (const group of results.children) {
        const tiles = [...group.lastChild.children];
        group.firstChild.textContent = group.dataset.source + ' (' + tiles.length + ')';
        for (const t of tiles) sourceCounts.set(t.dataset.source, (sourceCounts.get(t.dataset.source) || 0) + 1);
        for (const t of tiles) if (t.dataset.type) typeCounts.set(t.dataset.type, (typeCounts.get(t.dataset.type) || 0) + 1);
      }
      choices(bySource, sourceCounts);
      choices(byType, typeCounts);
      filters.hidden = !sourceCounts.size;
      filter();
    }
    const clearResults = () => { results.replaceChildren(); problems.replaceChildren(); count(); };
    function groupFor(source) {
      let group = [...results.children].find((g) => g.dataset.source === source);
      if (group) return group;
      group = el('section', { class: 'lib-group', 'data-source': source }, el('h5', {}), el('div', { class: 'lib-tiles' }));
      const order = sources.map((s) => s.label);
      if (order.indexOf(source) < 0) order.unshift(source);   // a real source reached through CoverFind: near the top
      results.insertBefore(group, [...results.children].find((g) => order.indexOf(g.dataset.source) > order.indexOf(source)) || null);
      return group;
    }
    let sources = [];
    let server = false;
    const ticked = new Map(); // what the person ticked or unticked, kept when the list is rebuilt
    function listSources() {
      sources = sourcesFor(item, server, () => ({ type: archiveType.value, collection: archiveCollection.value }));
      picks.replaceChildren(...sources.map((s) => {
        const box = el('input', { type: 'checkbox', onchange: () => ticked.set(s.id, box.checked) });
        box.checked = ticked.has(s.id) ? ticked.get(s.id) : s.on;
        s.box = box;
        return el('label', { class: 'lib-check', title: !server && s.id.startsWith('page-') ? 'Reads this site’s results page with FileCraft’s server on this computer (npm run library). Without it this site is skipped; CoverFind still covers it.' : '' }, box, s.label);
      }));
      /* Select all / Unselect all, so one or two sites are quick to pick. */
      const all = (on) => { for (const s of sources) { s.box.checked = on; ticked.set(s.id, on); } };
      picks.prepend(el('div', { class: 'lib-pick-all' },
        button('Select all', () => all(true)), button('Unselect all', () => all(false)),
        el('span', { class: 'lib-facts', text: sources.length + ' sites' })));
    }

    function tile(r, match) {
      const img = el('img', { alt: r.label, referrerpolicy: 'no-referrer', loading: 'lazy' });
      const about = [r.type, match == null ? '' : 'match ' + Math.round(match * 100) + '%'].filter(Boolean);
      const info = el('small', { class: 'lib-facts', text: about.join(' · ') });
      /* A larger picture that cannot be fetched falls back to the one already shown. */
      const use = () => guard(async () => {
        say('Fetching the picture…');
        let blob;
        try { blob = await fetchPicture(r.image); } catch (e) { if (r.thumb === r.image) throw e; blob = await fetchPicture(r.thumb); }
        await apply(blob, r.credit, { source: 'found', link: r.image, wrap: !!r.wrap });   /* a full wrap is cut into back, spine and front */
      });
      const b = el('button', { type: 'button', class: 'btn sm lib-thumb', title: r.label + '\n' + r.credit, onclick: use }, img, el('small', { text: r.label }), info);
      img.addEventListener('load', () => { if (r.thumb === r.image) info.textContent = [img.naturalWidth + '×' + img.naturalHeight, ...about].join(' · '); });
      img.addEventListener('error', () => {
        if (r.optional) { b.remove(); count(); } // a guessed address with nothing there
        else img.replaceWith(el('span', { class: 'lib-noimg', text: 'No preview' }));
      });
      img.src = r.thumb;
      b.dataset.type = r.type || '';
      b.dataset.match = String(match == null ? 1 : match);
      return b;
    }

    /* Best match first within its source. */
    function place(source, node) {
      if (!node.dataset.source) { node.dataset.source = source; node.append(el('small', { class: 'lib-src', text: source.replace(/ \(via CoverFind\)$/, ''), title: 'Found at ' + source })); }
      const list = groupFor(grouped.checked ? source : ALL).lastChild;
      const by = (c) => Number(c.dataset.rank || c.dataset.match);
      list.insertBefore(node, [...list.children].find((c) => by(c) < by(node)) || null);
    }

    let turn = 0;
    async function search() {
      const mine = ++turn;
      const q = query();
      const chosen = sources.filter((s) => s.box.checked);
      if (!q.title && !q.who && !q.isbn) return say('Type a title, a name or an ISBN first.');
      if (!chosen.length) return say('Tick at least one source.');
      clearResults();
      const loose = new Set(), tries = variants(q), shown = new Set();
      let found = 0, left = chosen.length;
      const report = () => say((left ? 'Searching… ' : found ? found + ' results. Pick a picture to use it as the ' + options.target() + '. Check its licence before you share it. ' : 'Nothing found. Try fewer words, or a search link below. ') +
        (loose.size ? 'Looser words were used too: ' + [...loose].join(', ') + '. ' : ''));
      report();
      await Promise.all(chosen.map(async (s) => {
        try {
          for (const [i, v] of tries.entries()) {
            const hits = (await politely(s.id, async () => (mine === turn ? s.run(v) : []))).filter((r) => !shown.has(r.image));
            if (mine !== turn) return;
            if (!hits.length) continue;
            if (i) loose.add('“' + join(v.title, v.who) + '”');
            found += hits.length;
            for (const r of hits) { shown.add(r.image); const t = tile(r, score(q, r.label)); t.dataset.rank = String(rank(q, r.label)); place(r.group || s.label, t); }
            count();
            if (!everyWording.checked) break;
          }
        } catch (e) { if (mine === turn) problems.append(el('li', { text: e && e.whole ? e.message : s.label + ': ' + ((e && e.message) || e) })); }
        left--;
        if (mine === turn) report();
      }));
    }

    const address = el('input', { type: 'url', placeholder: 'https://… address of a picture or a web page', 'aria-label': 'Address of a picture or a web page' });
    const pageButton = button('Pictures on that page', () => guard(async () => {
      if (!address.value.trim()) return say('Paste the page’s address first.');
      say('Reading the page…');
      const data = await (await relay('/api/art-page', { url: address.value.trim() })).json();
      turn++;
      clearResults();
      const host = new URL(data.url).host;
      for (const i of data.images) {
        const name = i.alt || i.url.split('/').pop().split('?')[0] || 'Picture';
        place(host, tile({ thumb: i.url, image: i.url, type: 'page picture', label: name, credit: i.url }));
      }
      count();
      say(data.images.length ? 'Pictures named on that page. Pick one to use it as the ' + options.target() + '.' : 'That page names no pictures. Some pages only add them with scripts.');
    }));
    pageButton.hidden = true;
    localServer().then((on) => { pageButton.hidden = !on; server = on; if (on) listSources(); });

    const keys = el('details', { class: 'lib-sources' }, el('summary', { text: 'Your own keys' }),
      el('p', { class: 'lib-facts', text: 'Optional, free from each site. Kept in this browser only and sent only to that site.' }),
      ...[['google', 'Google Books API key (books)'], ['discogs', 'Discogs token (music)'], ['tmdb', 'TMDB key (films and TV)']].map(([k, label]) =>
        el('label', {}, label, el('input', { type: 'password', value: stored(KEYS[k]), autocomplete: 'off', onchange: (e) => { store(KEYS[k], e.target.value.trim()); listSources(); } }))),
      el('label', {}, 'CoverFind address (your search tool)', el('input', { type: 'url', value: stored(KEYS.coverfind), placeholder: 'http://localhost:8737', onchange: (e) => { store(KEYS.coverfind, e.target.value.trim()); coverfindCheck = null; } })));

    const links = el('p', { class: 'lib-facts' }, 'Search in your browser, then drag or paste the picture here: ');
    const drawLinks = () => {
      while (links.childNodes.length > 1) links.lastChild.remove();
      for (const [label, href] of linksFor(item.shelf, query(), mySites())) links.append(outLink(label, href), ' ');
    };

    const siteName = el('input', { type: 'text', placeholder: 'Name' });
    const siteUrl = el('input', { type: 'url', placeholder: 'https://example.org/search?q={q}' });
    const siteList = el('ul', {});
    const saveSites = (list) => { store(SITES, list.length ? JSON.stringify(list) : ''); drawSites(); drawLinks(); };
    const drawSites = () => siteList.replaceChildren(...mySites().map((s, i) => el('li', {}, (s.name || s.url) + ' ',
      button('Remove', () => saveSites(mySites().filter((_, j) => j !== i))))));
    const own = el('details', { class: 'lib-sources' }, el('summary', { text: 'Your own search sites' }),
      el('p', { class: 'lib-facts', text: 'Add any site’s search address with {q} where the words go. It is only ever opened as a link.' }),
      el('div', { class: 'lib-address' }, siteName, siteUrl, button('Add site', () => {
        const site = { name: siteName.value.trim(), url: siteUrl.value.trim() };
        if (!siteLink(site, 'x')) return say('The address must start with http and contain {q}.');
        saveSites([...mySites(), site]);
        siteName.value = siteUrl.value = '';
        say('Added to the search links.');
      })), siteList);
    siteName.setAttribute('aria-label', 'Site name');
    siteUrl.setAttribute('aria-label', 'Search address with {q}');
    drawSites();

    const node = el('div', { class: 'lib-find' },
      el('div', { class: 'lib-fields' }, field('title', 'Title', start.title), field('who', book ? 'Author' : 'Artist', start.who), book ? field('isbn', 'ISBN', start.isbn) : null),
      picks,
      el('details', { class: 'lib-sources' }, el('summary', { text: 'Search options' }),
        el('label', { class: 'lib-check' }, everyWording, 'Also search every looser wording (slower, more results)'),
        el('div', { class: 'lib-filters' }, el('label', {}, 'Internet Archive type', archiveType), el('label', {}, 'Internet Archive collection', archiveCollection))),
      el('p', { class: 'lib-facts', text: 'Search sends the words above to the ticked sites, and nothing else.' }),
      el('div', { class: 'lib-actions' }, button('Search', () => guard(search), 'primary')),
      problems,
      filters,
      results,
      el('div', { class: 'lib-address' }, address, button('Use picture', () => { if (address.value.trim()) fromAddress(https(address.value.trim())); }), pageButton),
      links, own, keys);
    node.addEventListener('input', drawLinks);
    /* Author and ISBN empty: read them from the book itself (and Open Library by its ISBN), then fill them in. */
    if (book && (!start.who || !start.isbn) && window.FileCraftCatalogue && window.FileCraftCatalogue.details) {
      say('Reading the author and ISBN from the book…');
      window.FileCraftCatalogue.details(item).then((d) => {
        const filled = [];
        if (d.author && !inputs.who.value.trim()) { inputs.who.value = d.author; filled.push('author'); }
        if (d.isbn && inputs.isbn && !inputs.isbn.value.trim()) { inputs.isbn.value = d.isbn; filled.push('ISBN'); }
        drawLinks();
        say(filled.length ? 'Filled in the ' + filled.join(' and ') + ' from the book' + (d.where ? ' and ' + d.where : '') + (item.dewey ? '; Dewey ' + item.dewey + '.' : '.') : 'The book does not name its ' + [!d.author && 'author', !d.isbn && 'ISBN'].filter(Boolean).join(' or ') + '. Type it in, or search by title.');
      }).catch((e) => say('Could not read the book: ' + ((e && e.message) || e)));
    }
    listSources();
    drawLinks();

    /* A dropped or pasted picture file, or the address of one. */
    function take(data) {
      const file = Array.from((data && data.files) || []).find((f) => /^image\//.test(f.type));
      if (file) { guard(() => apply(file, file.name, { source: 'attached' })); return true; }
      const url = data && droppedAddress(data.getData('text/uri-list'), data.getData('text/html'), data.getData('text/plain'));
      if (url) { fromAddress(url); return true; }
      return false;
    }

    return { node, search, take, say };
  }

  /* Drop or paste anywhere on a dialog; `current` gives the panel showing at that moment. */
  function listen(dialog, current) {
    for (const type of ['dragenter', 'dragover', 'dragleave']) dialog.addEventListener(type, (e) => { e.preventDefault(); e.stopPropagation(); });
    dialog.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const p = current();
      if (p && !p.take(e.dataTransfer)) p.say('That drop holds no picture.');
    });
    dialog.addEventListener('paste', (e) => {
      if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      const p = current();
      if (p && p.take(e.clipboardData)) e.preventDefault();
    });
  }

  /* ---------- better art for fronts that are made up, or of unknown origin ---------- */
  function missingTasks(entries) {
    const out = [];
    for (const e of entries) {
      if (e.group && e.shelf === 'music') out.push({ head: e.items[0], items: e.items, title: e.title });
      else for (const it of e.group ? e.items : [e]) out.push({ head: it, items: [it], title: it.title });
    }
    return out;
  }

  const nameOf = (t) => t.title + (t.head.artist || t.head.author ? ' · ' + (t.head.artist || t.head.author) : '');
  const covers = (n) => n + ' cover' + (n === 1 ? '' : 's');

  /* Searches the ticked-by-default sites with the item's own words only, and returns the first certain picture. */
  async function certainCover(item, server) {
    const q = queryFor(item);
    if (!q.isbn && !(q.title && q.who && q.year)) return null; // nothing could be certain, so nothing is sent
    for (const s of sourcesFor(item, server, () => ({})).filter((x) => x.on)) {
      const hits = await politely(s.id, () => s.run(q)).catch(() => []);
      for (const r of hits.filter((x) => sameWork(q, x))) {
        const blob = await fetchPicture(r.image).catch(() => null);
        if (blob) return { blob, r };
      }
    }
    return null;
  }

  function batch(entries) {
    const Art = root.FileCraftArt;
    let tasks = missingTasks(entries);
    const status = el('p', { class: 'lib-facts', role: 'status' });
    const say = (t) => { status.textContent = t || ''; };
    const heading = el('h4', {});
    const body = el('div', {});
    const d = el('dialog', { class: 'lib-dialog lib-case' }, el('h3', { text: 'Find better art' }), heading, body, status);
    let at = -1, turn = 0, closed = false, started = false, used = 0;

    async function next() {
      const mine = ++turn; // a second Skip makes the first search for the next item give up
      current = null;
      body.replaceChildren();
      say('Looking for the next made or unknown cover…');
      let flag = '';
      while (++at < tasks.length) {
        flag = await Art.flagOf(tasks[at].head, 'front').catch(() => '');
        if (closed || mine !== turn) return;
        if (flag === 'generated' || flag === 'unknown') break;
      }
      if (closed) return;
      if (at >= tasks.length) { heading.textContent = used ? 'Done: ' + covers(used) + ' added.' : 'Done.'; say(''); return; }
      const t = tasks[at];
      heading.textContent = nameOf(t) + ' (' + (at + 1) + ' of ' + tasks.length + ') · cover now: ' + root.FileCraftArtModel.FLAGS[flag];
      say('');
      const p = panel({
        item: t.head, target: () => 'front',
        say: (text) => { if (mine === turn) say(text); },
        use: async (blob, credit, meta) => {
          for (const it of t.items) await Art.set(it, 'front', blob, credit, meta);
          used++;
          if (mine === turn) next();
        },
      });
      current = p;
      body.append(p.node);
      if (started) p.search().catch((e) => say(e.message));
    }

    let current = null;
    listen(d, () => current);

    /* Picks only certain matches, only where there is no picture of the person's own; the rest wait for them. */
    async function pickCertain() {
      const mine = ++turn;
      current = null;
      body.replaceChildren();
      const done = el('ul', { class: 'lib-picked' }), left = [];
      const stop = button('Stop', () => { turn++; finish('Stopped.'); });
      body.append(stop, done);
      let picked = 0;
      function finish(text) {
        stop.remove();
        heading.textContent = text + ' ' + covers(picked) + ' picked automatically; ' + left.length + ' need your pick.';
        say('');
        if (left.length) body.prepend(button('Choose the ' + left.length + ' yourself', () => { tasks = left; at = -1; started = true; skip.hidden = false; next(); }, 'primary'));
      }
      const server = await localServer();
      for (const [i, t] of tasks.entries()) {
        if (closed || mine !== turn) return;
        heading.textContent = 'Checking ' + (i + 1) + ' of ' + tasks.length + ': ' + nameOf(t);
        const flag = await Art.flagOf(t.head, 'front').catch(() => '');
        if (flag !== 'generated' && flag !== 'unknown') continue;
        const bare = [];
        for (const it of t.items) if (!(await Art.own(it, 'front'))) bare.push(it);
        const found = flag === 'generated' && bare.length === t.items.length ? await certainCover(t.head, server) : null;
        if (closed || mine !== turn) { if (!closed) left.push(...tasks.slice(i)); return; }
        try {
          if (!found) { left.push(t); continue; }
          for (const it of bare) await Art.set(it, 'front', found.blob, found.r.credit, { source: 'found', link: found.r.image, auto: true });
        } catch (e) { left.push(t); continue; }
        picked++;
        const row = el('li', {}, nameOf(t) + ': ' + found.r.credit + ' ');
        const undo = button('Undo', async () => {
          undo.disabled = true;
          for (const it of bare) await Art.set(it, 'front', null);
          row.replaceChildren(nameOf(t) + ': undone');
        });
        row.append(undo);
        done.append(row);
      }
      finish('Done.');
    }

    const certain = el('input', { type: 'checkbox' });
    const choice = el('label', { class: 'lib-check' }, certain, 'Pick automatically when the match is certain: the same ISBN, or title, author or artist and year all agree. Only for made (Generated) covers, each with Undo.');
    const startButton = button('Start searching', () => {
      started = true;
      startButton.remove();
      choice.remove();
      if (certain.checked) { skip.hidden = true; at = -1; pickCertain().catch((e) => say(e.message)); } else if (current) current.search().catch((e) => say(e.message));
    }, 'primary');
    const note = el('p', { class: 'lib-facts', text: 'For covers that are Generated or Unknown. Start searches the ticked sites for each item in turn, sending its title and author or artist (and ISBN). Nothing is applied until you pick it, unless you tick the box.' });
    d.insertBefore(note, heading);
    d.insertBefore(choice, heading);
    d.insertBefore(startButton, heading);
    const skip = button('Skip', () => next());
    d.append(el('div', { class: 'lib-dialog-foot' }, skip, button('Close', () => d.close())));
    d.addEventListener('close', () => { closed = true; d.remove(); });
    (document.querySelector('.lib') || document.body).append(d);
    if (window.FileCraftWindow) window.FileCraftWindow.dress(d);
    d.showModal();
    next();
  }

  root.FileCraftFind = { panel, listen, batch, missingTasks, fetchPicture };
})(typeof window !== 'undefined' ? window : globalThis);
