/* Front, spine and back art for every Library item, drawn on the same shelf model as ABDGCraft's Book skins
   (kinds, sizes in mm, spine thickness, wrap = back | spine | front, views Front / Spine / Wrap / Standing).
   Local art comes first; anything online is asked for one click at a time. */
(function (root) {
  'use strict';

  const FACES = ['front', 'spine', 'back'];

  /* ---------- model (no DOM) ---------- */
  const KINDS = {
    book: { label: 'Book', w: 152, h: 229, board: 2.5, pages: 300 },
    comic: { label: 'Comic', w: 168, h: 260, board: 0.15, pages: 48 },
    mag: { label: 'Magazine', w: 210, h: 276, board: 0.15, pages: 96 },
    paper: { label: 'Newspaper', w: 279.4, h: 431.8, board: 0.15, pages: 32 },
    cd: { label: 'CD case', w: 142, h: 125, spine: 10 },
    dvd: { label: 'Disc case', w: 135, h: 190, spine: 14 },
  };
  const SHELF_KIND = { music: 'cd', video: 'dvd', books: 'book', comics: 'comic', magazines: 'mag', newspapers: 'paper' };

  function geom(item) {
    const kind = SHELF_KIND[item.shelf] || 'book';
    const K = KINDS[kind];
    const pages = Math.max(4, Number(item.pages) || K.pages || 0);
    const spine = K.spine || Math.max(kind === 'book' ? 3 : 2, Math.round((pages / 2 * 0.1 + 2 * K.board) * 10) / 10);
    return { kind, label: K.label, w: K.w, h: K.h, spine };
  }

  /* Cut positions (0–1) of a flat wrap laid out back | spine | front. */
  function wrapCuts(g) {
    const total = 2 * g.w + g.spine;
    return [g.w / total, (g.w + g.spine) / total];
  }

  const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp'];
  const NAMES = { front: ['front'], spine: ['spine', 'binder'], back: ['back'] };

  /* Sidecar art next to a file: "<name>-back.jpg", "<name>.spine.jpg" (ABDGCraft naming), and folder-wide
     "back.jpg" / "spine.jpg" / "binder.jpg" when the folder holds one title (or one album).
     files: Map of lower-case file name -> entry. Returns { face: entry }. */
  function sidecars(files, stem, shared) {
    const out = {};
    const find = (base) => IMAGE_EXT.map((x) => files.get(base + x)).find(Boolean);
    for (const face of FACES) {
      let hit = null;
      for (const n of NAMES[face]) hit = hit || find(stem + '.' + n) || find(stem + '-' + n);
      if (!hit && shared) for (const n of NAMES[face]) hit = hit || find(n);
      if (hit) out[face] = hit;
    }
    return out;
  }

  function colourFor(text) {
    let h = 2166136261;
    for (const c of String(text || '')) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0;
    return 'hsl(' + (h % 360) + ' ' + (30 + (h >>> 9) % 25) + '% ' + (24 + (h >>> 17) % 16) + '%)';
  }

  const safeName = (s) => String(s || 'art').replace(/[^\p{L}\p{N} ._-]+/gu, '_').replace(/^[. ]+/, '').slice(0, 80).trim() || 'art';

  /* ---------- what may be asked online, and how the answers are read ---------- */
  const words = (item) => [item.shelf === 'music' ? item.album || item.title : item.series || item.title, item.artist || item.author].filter(Boolean).join(' ');

  function openverseUrl(query) {
    return 'https://api.openverse.org/v1/images/?page_size=12&license=cc0,pdm,by,by-sa&q=' + encodeURIComponent(query);
  }
  function openverseResults(data) {
    return ((data && data.results) || []).filter((r) => /^https:\/\//i.test(r.thumbnail || '')).map((r) => ({
      thumb: r.thumbnail, image: r.thumbnail, label: r.title || 'Untitled',
      credit: [r.title, r.creator, ('CC ' + (r.license || '') + ' ' + (r.license_version || '')).trim(), r.foreign_landing_url].filter(Boolean).join(' · '),
    }));
  }
  function openLibraryUrl(item) {
    return 'https://openlibrary.org/search.json?limit=12&fields=cover_i,title,author_name&title=' + encodeURIComponent(item.series && item.shelf !== 'books' ? item.series : item.title) +
      (item.author ? '&author=' + encodeURIComponent(item.author) : '');
  }
  function openLibraryResults(data) {
    return ((data && data.docs) || []).filter((d) => Number.isInteger(d.cover_i)).map((d) => ({
      thumb: 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-M.jpg',
      image: 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-L.jpg',
      label: [d.title, (d.author_name || [])[0]].filter(Boolean).join(' · '),
      credit: 'Open Library cover ' + d.cover_i,
    }));
  }

  const LINKS = [
    ['Openverse (openly licensed)', (q) => 'https://openverse.org/search/image?q=' + encodeURIComponent(q)],
    ['Wikimedia Commons', (q) => 'https://commons.wikimedia.org/w/index.php?search=' + encodeURIComponent(q) + '&title=Special:MediaSearch&type=image'],
    ['ClipArtCraft', () => 'https://xoxide101.github.io/clipartcraft/'],
    ['ABDGCraft (book skins)', () => 'https://github.com/xoxide101/abdgcraft'],
  ];

  /* Book cover, spine and binding sources: links out only. Each was opened and its terms read before it was listed. */
  const FREE = 'free/public domain', CHECK = 'check licence', REF = 'paid/reference only';
  const BOOK_LINKS = [
    ['Public Domain Image Archive', 'https://pdimagearchive.org/', FREE],
    ['British Library: Book Covers', 'https://www.flickr.com/photos/britishlibrary/albums/72157639959761466', FREE],
    ['Library of Congress: Art of the Book', 'https://www.loc.gov/free-to-use/art-of-the-book/', FREE],
    ['Library of Congress: Classic Children\u2019s Books', 'https://www.loc.gov/free-to-use/classic-childrens-books/', FREE],
    ['Public Domain Review: Art of Book Covers', 'https://publicdomainreview.org/collection/the-art-of-book-covers-1820-1914/', CHECK],
    ['NYPL Digital Collections: book covers', 'https://digitalcollections.nypl.org/search/index?filters%5Bgenre%5D%5B%5D=Book+covers', CHECK],
    ['Century Library: book covers', 'https://centurylibrary.com/product-category/patterns-textures/book-covers/', CHECK],
    ['Stanford: Beautiful Books', 'https://exhibits.stanford.edu/beautifulbooks', CHECK],
    ['BookScans: vintage paperbacks', 'https://bookscans.com/', REF],
    ['Book Cover Archive', 'https://bookcoverarchive.com/', REF],
    ['Letterform Archive Online', 'https://oa.letterformarchive.org/', REF],
    ['Hyacinth Bindery: cover and spine SVGs', 'https://www.hyacinthbindery.com/', REF],
  ];
  const bookLinks = (item) => (item.shelf === 'music' || item.shelf === 'video' ? [] : BOOK_LINKS);

  const model = { FACES, KINDS, geom, wrapCuts, sidecars, colourFor, safeName, openverseUrl, openverseResults, openLibraryUrl, openLibraryResults, bookLinks };
  if (typeof module !== 'undefined' && module.exports) module.exports = model;
  root.FileCraftArtModel = model;
  if (typeof document === 'undefined') return;

  /* ---------- storage: the person's own choice wins over what was found beside the file ---------- */
  const Core = root.FileCraftLibCore;
  const Store = root.FileCraftLibStore;
  const Sources = root.FileCraftLibSources;

  const key = (item, face) => 'art\u0001' + Sources.stateKey(item) + '\u0001' + face;

  const chosen = (item, face) => Store.get('covers', key(item, face));

  async function get(item, face) {
    const own = await chosen(item, face);
    if (own) return own.blob;
    if (face === 'front') return Sources.coverFor(item);
    return Sources.artFile(item, face).catch(() => null);
  }

  /* Redraw any image through a canvas: bounds its size and drops anything active (SVG scripts never run in <img>). */
  function toBitmap(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a picture this browser can show.')); };
      img.src = url;
    });
  }
  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }
  const toBlob = (c, type) => new Promise((resolve) => c.toBlob(resolve, type || 'image/jpeg', 0.88));

  async function normalise(blob, sx0, sx1) {
    const img = await toBitmap(blob);
    const w = img.naturalWidth || 600, h = img.naturalHeight || 900;
    const x = (sx0 || 0) * w, cut = ((sx1 == null ? 1 : sx1) * w) - x;
    const scale = Math.min(1, 1600 / Math.max(cut, h));
    const c = canvas(cut * scale, h * scale);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, x, 0, cut, h, 0, 0, c.width, c.height);
    return toBlob(c);
  }

  const urls = new Map(); // key -> object URL (or '' when there is no art)
  async function urlFor(item, face) {
    const k = key(item, face);
    if (!urls.has(k)) {
      const blob = await get(item, face).catch(() => null);
      if (!blob) return '';
      urls.set(k, URL.createObjectURL(blob));
    }
    return urls.get(k);
  }
  function changed(item) {
    for (const face of FACES) {
      const k = key(item, face);
      if (urls.has(k)) URL.revokeObjectURL(urls.get(k));
      urls.delete(k);
    }
    root.dispatchEvent(new CustomEvent('fc-lib-art', { detail: { id: item.id } }));
  }

  /* The hook other apps use to hand art back: FileCraftArt.set(item, 'back', blob, 'made in …'). */
  async function set(item, face, blob, credit) {
    if (!FACES.includes(face)) throw new Error('Art faces are front, spine and back.');
    if (blob) await Store.put('covers', key(item, face), { blob: await normalise(blob), credit: credit || '' });
    else await Store.del('covers', key(item, face));
    changed(item);
  }
  async function setWrap(item, blob) {
    const [a, b] = wrapCuts(geom(item));
    const parts = { back: [0, a], spine: [a, b], front: [b, 1] };
    for (const face of FACES) await Store.put('covers', key(item, face), { blob: await normalise(blob, ...parts[face]), credit: '' });
    changed(item);
  }

  /* ---------- stand-ins, so every item has all three faces ---------- */
  function drawStandIn(item, face, height, width) {
    const g = geom(item);
    const s = height / g.h;
    const c = canvas(width || (face === 'spine' ? g.spine : g.w) * s, height);
    const x = c.getContext('2d');
    x.fillStyle = colourFor(item.series || item.album || item.title);
    x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#f4efe4';
    x.textBaseline = 'middle';
    const who = item.artist || item.author || '';
    if (face === 'spine') {
      x.translate(c.width / 2, 0);
      x.rotate(Math.PI / 2);
      x.font = '600 ' + Math.max(9, Math.min(c.width * 0.55, height * 0.09)) + 'px system-ui, sans-serif';
      x.fillText(item.title + (who ? '  ·  ' + who : ''), height * 0.04, 0, height * 0.92);
    } else {
      x.textAlign = 'center';
      x.font = '600 ' + Math.round(height * 0.055) + 'px system-ui, sans-serif';
      x.fillText(item.title, c.width / 2, height * (face === 'front' ? 0.3 : 0.12), c.width * 0.86);
      x.font = Math.round(height * 0.04) + 'px system-ui, sans-serif';
      if (who) x.fillText(who, c.width / 2, height * (face === 'front' ? 0.4 : 0.2), c.width * 0.86);
    }
    return c;
  }
  const standIns = new Map();
  function standInUrl(item, face, size) {
    const height = size ? size.h * 2 : face === 'spine' ? 480 : 640;
    const width = size ? size.w * 2 : 0;
    const k = key(item, face) + '|' + item.title + '|' + width + 'x' + height;
    if (!standIns.has(k)) standIns.set(k, drawStandIn(item, face, height, width).toDataURL('image/jpeg', 0.85));
    return standIns.get(k);
  }

  /* A face painted onto a node: a stand-in at once, the real art when it is found. */
  function paint(node, item, face, size) {
    node.style.backgroundImage = 'url("' + standInUrl(item, face, size) + '")';
    urlFor(item, face).then((url) => {
      if (url) { node.style.backgroundImage = 'url("' + url + '")'; node.classList.add('has-art'); }
    });
  }

  /* One spine on the shelf; shown at 1 mm = 0.8 px high, and at least thick enough to touch. */
  function spine(item, label, onclick) {
    const g = geom(item);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lib-spine';
    b.title = label;
    b.setAttribute('aria-label', label);
    const size = { w: Math.max(22, Math.round(g.spine * 2)), h: Math.max(100, Math.min(250, Math.round(g.h * 0.8))) };
    b.style.width = size.w + 'px';
    b.style.height = size.h + 'px';
    b.addEventListener('click', onclick);
    paint(b, item, 'spine', size);
    return b;
  }

  /* ---------- the case view ---------- */
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(label, fn, cls) {
    const b = el('button', 'btn sm' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function pickImage(then) {
    const input = el('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.addEventListener('change', () => { if (input.files[0]) then(input.files[0]); });
    input.click();
  }

  async function fetchJson(url) {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(new URL(url).host + ' answered with HTTP ' + res.status + '.');
    return res.json();
  }

  /* Online sources for an item. Nothing here runs until the person presses its button. */
  function finders(item) {
    const out = [];
    if (item.shelf === 'music' && root.FileCraftAlbums) {
      out.push({
        label: 'Cover Art Archive (front, spine, back)', sends: 'MusicBrainz and the Cover Art Archive',
        query: [item.albumArtist || item.artist, item.album || item.title].filter(Boolean).join(' · '),
        run: async () => {
          const A = root.FileCraftAlbums;
          const found = await A.lookup({ artist: item.albumArtist || item.artist, album: item.album || item.title }, { limit: 5, source: 'musicbrainz' });
          if (found.source !== 'MusicBrainz') {
            if (found.note) throw new Error(found.note);
            return [];
          }
          const results = [];
          for (const rel of found.candidates.slice(0, 3)) {
            const art = await A.caaRelease(rel.id);
            for (const im of art.images || []) {
              results.push({ thumb: A.caaImageUrl(im, 250), image: A.caaImageUrl(im, 1200), label: A.caaTypeLabel(im) + ' · ' + rel.title, credit: 'Cover Art Archive, release ' + rel.id });
            }
          }
          return results;
        },
      });
    }
    if (item.shelf !== 'music' && item.shelf !== 'video') {
      const sent = [item.series && item.shelf !== 'books' ? item.series : item.title, item.author].filter(Boolean).join(' · ');
      out.push({ label: 'Open Library (book covers)', sends: 'Open Library', query: sent, run: async () => openLibraryResults(await fetchJson(openLibraryUrl(item))) });
    }
    /* Artwork is tagged by subject, so adding the author would match almost nothing. */
    const subject = (item.shelf === 'music' ? item.album : item.series) || item.title;
    out.push({ label: 'Openverse (openly licensed art)', sends: 'Openverse', query: subject, run: async () => openverseResults(await fetchJson(openverseUrl(subject))) });
    return out;
  }

  async function exportArt(item) {
    const g = geom(item);
    const name = safeName(item.title);
    const files = [];
    for (const face of FACES) {
      const blob = await get(item, face) || await toBlob(drawStandIn(item, face, 1400));
      const jpeg = blob.type === 'image/jpeg' ? blob : await normalise(blob);
      files.push({ name: name + '.' + face + '.jpg', data: new Uint8Array(await jpeg.arrayBuffer()) });
    }
    const info = { title: item.title, mm: [g.w, g.h, g.spine] };
    files.push({ name: name + '.json', data: new TextEncoder().encode(JSON.stringify(info, null, 1)) });
    const zip = await root.FileCraftZip.make(files);
    const url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
    const a = el('a');
    a.href = url;
    a.download = name + '.art.zip';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function openCase(item) {
    const g = geom(item);
    const d = el('dialog', 'lib-dialog lib-case');
    const stage = el('div', 'lib-stage');
    const status = el('p', 'lib-facts');
    status.setAttribute('role', 'status');
    const online = el('div', 'lib-found');
    let view = 'front', turn = 30;
    const say = (t) => { status.textContent = t || ''; };
    const guard = async (fn) => { try { await fn(); } catch (e) { say((e && e.message) || String(e)); } };

    const face = (name, scale) => {
      const n = el('div', 'lib-face lib-face-' + name);
      n.style.width = (name === 'spine' ? g.spine : g.w) * scale + 'px';
      n.style.height = g.h * scale + 'px';
      n.setAttribute('role', 'img');
      n.setAttribute('aria-label', name + ' of ' + item.title);
      paint(n, item, name);
      return n;
    };

    function draw() {
      const room = Math.min(440, Math.max(240, (root.innerWidth || 400) - 80));
      const scale = Math.min(view === 'wrap' ? room / (2 * g.w + g.spine) : 220 / g.w, 280 / g.h);
      stage.replaceChildren();
      if (view === 'wrap') {
        const row = el('div', 'lib-wrap');
        row.append(face('back', scale), face('spine', scale), face('front', scale));
        stage.append(row);
      } else if (view === 'standing') {
        const solid = el('div', 'lib-solid');
        const w = g.w * scale, t = g.spine * scale;
        solid.style.width = w + 'px';
        solid.style.height = g.h * scale + 'px';
        const front = face('front', scale), back = face('back', scale), side = face('spine', scale);
        front.style.transform = 'translateZ(' + t / 2 + 'px)';
        back.style.transform = 'rotateY(180deg) translateZ(' + t / 2 + 'px)';
        side.style.transform = 'translateX(' + -t / 2 + 'px) rotateY(-90deg)';
        solid.append(front, back, side);
        solid.style.transform = 'rotateY(' + turn + 'deg)';
        const range = el('input');
        range.type = 'range';
        range.min = '-180';
        range.max = '180';
        range.value = String(turn);
        range.setAttribute('aria-label', 'Turn');
        range.addEventListener('input', () => { turn = Number(range.value); solid.style.transform = 'rotateY(' + turn + 'deg)'; });
        stage.append(solid, range);
      } else {
        stage.append(face(view, view === 'spine' ? 280 / g.h : scale));
      }
      for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.view === view));
    }

    const tabs = el('div', 'lib-tabs');
    for (const [id, label] of [['front', 'Front'], ['spine', 'Spine'], ['back', 'Back'], ['wrap', 'Wrap'], ['standing', 'Standing']]) {
      const b = button(label, () => { view = id; draw(); });
      b.dataset.view = id;
      tabs.append(b);
    }

    const target = () => (FACES.includes(view) ? view : 'front');
    async function use(result) {
      say('Fetching the picture…');
      const res = await fetch(result.image, { referrerPolicy: 'no-referrer' });
      if (!res.ok) throw new Error('The picture could not be fetched (HTTP ' + res.status + ').');
      const where = target();
      await set(item, where, await res.blob(), result.credit);
      draw();
      say('Used as the ' + where + '. ' + result.credit);
    }

    function search(finder) {
      online.replaceChildren(
        el('p', 'lib-facts', 'This sends “' + (finder.query || words(item)) + '” to ' + finder.sends + '. Nothing else is sent, and nothing happens until you press Search.'),
        button('Search', () => guard(async () => {
          say('Searching…');
          const results = await finder.run();
          say(results.length ? 'Pick a picture to use it as the ' + target() + '. Check its licence before you share it.' : 'Nothing found.');
          online.replaceChildren(...results.map((r) => {
            const b = button('', () => guard(() => use(r)), 'lib-thumb');
            const img = el('img');
            img.alt = r.label;
            img.referrerPolicy = 'no-referrer';
            img.loading = 'lazy';
            img.src = r.thumb;
            b.append(img, el('small', null, r.label));
            b.title = r.credit;
            return b;
          }));
        }), 'primary'));
    }

    const actions = el('div', 'lib-actions');
    actions.append(
      button('Load picture', () => pickImage((f) => guard(async () => { const where = target(); await set(item, where, f, f.name); draw(); say('Saved as the ' + where + '.'); }))),
      button('Load full wrap', () => pickImage((f) => guard(async () => { await setWrap(item, f); view = 'wrap'; draw(); say('Cut into back, spine and front.'); }))),
      button('Remove my picture', () => guard(async () => { const where = target(); await set(item, where, null); draw(); say('Removed your ' + where + ' picture.'); })),
      button('Export for ABDGCraft', () => guard(() => exportArt(item))));

    const find = el('div', 'lib-actions');
    find.append(el('span', 'lib-facts', 'Find online:'), ...finders(item).map((f) => button(f.label, () => search(f))));
    const links = el('p', 'lib-facts', 'Clip art and art makers: ');
    for (const [label, href] of LINKS) {
      const a = el('a', null, label);
      a.href = href(words(item));
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      links.append(a, ' ');
    }

    const sources = [];
    if (bookLinks(item).length) {
      const box = el('details', 'lib-sources');
      const list = el('ul');
      for (const [label, url, terms] of bookLinks(item)) {
        const a = el('a', null, label);
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        const li = el('li');
        li.append(a, el('span', 'lib-facts', ' · ' + terms));
        list.append(li);
      }
      box.append(el('summary', null, 'Book cover and binding sources'), list);
      sources.push(box);
    }

    const foot = el('div', 'lib-dialog-foot');
    foot.append(button('Close', () => d.close()));
    d.append(el('h3', null, item.title), el('p', 'lib-facts', g.label + ' · ' + g.w + ' × ' + g.h + ' mm · spine ' + g.spine + ' mm'),
      tabs, stage, actions, status, find, online, links, ...sources, foot);
    d.addEventListener('close', () => d.remove());
    (document.querySelector('.lib') || document.body).append(d);
    draw();
    d.showModal();
  }

  Core.registerAction({ id: 'art', label: 'Covers and spine', order: 40, test: () => true, run: async (item) => openCase(item) });

  root.FileCraftArt = { get, set, setWrap, geom, paint, spine, open: openCase };
})(typeof window !== 'undefined' ? window : globalThis);
