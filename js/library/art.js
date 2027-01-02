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
  /* Bindings for a book (2027-01-01). A hardback's boards stand out past the pages; a paperback is one printed card
     cover (back, spine, front in one piece), perfect bound and cut flush with the pages, so it is square all round and
     its spine is only the pages plus thin card. Trims in mm: novels, then the usual computer-book sizes. */
  const BINDINGS = {
    hardback: { label: 'Hardback 152 × 229 mm', w: 152, h: 229, board: 2.5 },
    pocket: { label: 'Paperback, pocket 108 × 175 mm', w: 108, h: 175, board: 0.3 },
    trade: { label: 'Paperback, trade 152 × 229 mm', w: 152, h: 229, board: 0.3 },
    it178: { label: 'Paperback, computer book 178 × 233 mm', w: 178, h: 233, board: 0.3 },
    it178b: { label: 'Paperback, computer book 178 × 235 mm', w: 178, h: 235, board: 0.3 },
    it187: { label: 'Paperback, computer book 187 × 235 mm', w: 187, h: 235, board: 0.3 },
    it191: { label: 'Paperback, computer book 191 × 235 mm', w: 191, h: 235, board: 0.3 },
    it254: { label: 'Paperback, computer book 178 × 254 mm', w: 178, h: 254, board: 0.3 },
    it203: { label: 'Paperback, workbook 203 × 254 mm', w: 203, h: 254, board: 0.3 },
  };
  const SHELF_KIND = { music: 'cd', video: 'dvd', books: 'book', comics: 'comic', magazines: 'mag', newspapers: 'paper', lessons: 'dvd' };

  function geom(item) {
    const kind = SHELF_KIND[item.shelf] || 'book';
    const K = kind === 'book' && BINDINGS[item.binding] ? Object.assign({}, KINDS.book, BINDINGS[item.binding], { label: BINDINGS[item.binding].label.split(' ')[0].replace(',', '') }) : KINDS[kind];
    const pages = Math.max(4, Number(item.pages) || K.pages || 0);
    const spine = K.spine || Math.max(kind === 'book' ? 3 : 2, Math.round((pages / 2 * 0.1 + 2 * K.board) * 10) / 10);
    return { kind, label: K.label, w: K.w, h: K.h, spine, binding: kind === 'book' ? (BINDINGS[item.binding] ? item.binding : 'hardback') : '' };
  }

  /* Cut positions (0–1) of a flat wrap laid out back | spine | front. */
  function wrapCuts(g) {
    const total = 2 * g.w + g.spine;
    return [g.w / total, (g.w + g.spine) / total];
  }

  /* Where back, spine and front sit in a flat picture of a wrap. A real dust-jacket scan also holds the two
     flaps at its ends: when the picture is clearly wider than back + spine + front at this book's size, the same
     width is left off each end. Returns { back: [x0, x1], spine: [...], front: [...] } as 0–1 of the width. */
  function jacketCuts(g, width, height) {
    const [a, b] = wrapCuts(g);
    const inner = width && height ? height * (2 * g.w + g.spine) / g.h : 0;
    const m = inner && width > inner * 1.08 ? (width - inner) / 2 / width : 0;
    const at = (t) => m + t * (1 - 2 * m);
    return { back: [at(0), at(a)], spine: [at(a), at(b)], front: [at(b), at(1)], flap: m };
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

  /* the polar opposite of a lettering colour, for its fine outline: black round light letters, white round dark ones */
  function outlineFor(ink) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(String(ink || ''));
    const lum = m ? (0.2126 * parseInt(m[1], 16) + 0.7152 * parseInt(m[2], 16) + 0.0722 * parseInt(m[3], 16)) / 255 : 1;
    return lum > 0.5 ? '#000' : '#fff';
  }

  /* Outline on spine lettering: on unless turned off (the Library's Outline tick) */
  const outlineOn = () => { try { return root.localStorage.getItem('fc-spine-outline') !== 'off'; } catch (e) { return true; } };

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

  /* ---------- where a picture came from ---------- */
  const FLAGS = { original: 'Original', found: 'Found', attached: 'Attached', generated: 'Generated', unknown: 'Unknown' };

  /* The flag of a front that nobody chose: what the file carried, what a catalogue sent, or nothing. */
  function autoFlag(item, hasCover) {
    if (!hasCover) return 'generated';
    return item.coverUrl && !item.coverPath ? 'unknown' : 'original';
  }

  /* A book "cover" that is only a page of print: nearly all paper, no colour, many thin lines of ink. RGBA pixels. */
  function looksLikeText(data, w, h) {
    let paper = 0, colour = 0, lines = 0, tall = 0, run = 0;
    for (let y = 0; y <= h; y++) {
      let ink = 0;
      for (let x = 0; y < h && x < w; x++) {
        const i = (y * w + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
        const light = (r * 3 + g * 6 + b) / 10;
        if (light > 200) paper++;
        else if (light < 160) ink++;
        if (Math.max(r, g, b) - Math.min(r, g, b) > 45) colour++;
      }
      if (ink > w * 0.01) run++;
      else if (run) {
        if (run <= h * 0.05) lines++;
        else if (run > h * 0.12) tall += run;
        run = 0;
      }
    }
    return paper > w * h * 0.75 && colour < w * h * 0.03 && lines >= 8 && tall < h * 0.2;
  }

  /* A spine title as one or two lines no longer than `max`: broken only between words, at a
     subtitle mark if both halves fit, else balanced. Shrinks to the smallest size, then ellipsis. */
  function spineLines(text, max, measure, sizes) {
    sizes = sizes || [14, 13, 12];
    const all = String(text || '').trim();
    const words = all.split(/\s+/);
    for (const size of sizes) {
      const fits = (v) => measure(v, size) <= max;
      if (fits(all)) return { size, lines: [all] };
      const mark = /^(.{3,}?)(?:\s+[-–—|]\s+|:\s+)(.{3,})$/.exec(all);
      if (mark && fits(mark[1]) && fits(mark[2])) return { size, lines: [mark[1], mark[2]] };
      let best = null;
      for (let i = 1; i < words.length; i++) {
        const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
        const wide = Math.max(measure(lines[0], size), measure(lines[1], size));
        if (wide <= max && (!best || wide < best.wide)) best = { wide, lines };
      }
      if (best) return { size, lines: best.lines };
    }
    const size = sizes[sizes.length - 1];
    const cut = (v) => {
      if (measure(v, size) <= max) return v;
      const part = v.split(' ');
      while (part.length > 1 && measure(part.join(' ') + '…', size) > max) part.pop();
      let out = part.join(' ');
      // A single word longer than the spine has nowhere else to break.
      while (out.length > 1 && measure(out + '…', size) > max) out = out.slice(0, -1);
      return out + '…';
    };
    let n = 1;
    while (n < words.length && measure(words.slice(0, n + 1).join(' '), size) <= max) n++;
    const first = cut(words.slice(0, n).join(' '));
    const rest = words.slice(n).join(' ');
    return { size, lines: rest ? [first, cut(rest)] : [first] };
  }

  const model = { spineLines, FACES, KINDS, BINDINGS, geom, wrapCuts, jacketCuts, sidecars, colourFor, safeName, openverseUrl, openverseResults, openLibraryUrl, openLibraryResults, bookLinks, FLAGS, autoFlag, looksLikeText };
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
    const scale = Math.min(1, 2400 / Math.max(cut, h));   // sharp enough for a full-height reader page on a 2× screen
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
    edgeCache.delete(key(item, 'front'));
    for (const face of FACES) {
      const k = key(item, face);
      if (urls.has(k)) URL.revokeObjectURL(urls.get(k));
      urls.delete(k);
    }
    root.dispatchEvent(new CustomEvent('fc-lib-art', { detail: { id: item.id } }));
  }

  const flagKey = (item, face) => 'flag\u0001' + Sources.stateKey(item) + '\u0001' + face;

  /* What the picture on a face is: the person's correction, else what was recorded when it was chosen. */
  async function flagOf(item, face) {
    face = face || 'front';
    const said = await Store.get('covers', flagKey(item, face));
    if (said) return said;
    const own = await chosen(item, face);
    if (own) return FLAGS[own.source] ? own.source : 'unknown';
    if (face !== 'front') return (await Sources.artFile(item, face).catch(() => null)) ? 'original' : 'generated';
    if (await Sources.coverFor(item).catch(() => null)) return autoFlag(item, true);
    // Nothing cached means the file could not be read this time, so there is no telling.
    return (await Sources.cachedCover(item)) === undefined ? 'unknown' : 'generated';
  }
  async function setFlag(item, face, flag) {
    if (FLAGS[flag]) await Store.put('covers', flagKey(item, face), flag);
    else await Store.del('covers', flagKey(item, face));
    changed(item);
  }

  /* Only books: a newspaper's or magazine's first page is its front, however much print it holds. */
  const TEXT_COVERS = ['pdf', 'djvu', 'djv', 'epub', 'mobi', 'azw', 'azw3', 'fb2'];
  const verdicts = new Map();
  async function isTextPage(item, blob) {
    if (item.shelf !== 'books' || !TEXT_COVERS.includes(item.ext) || item.coverPath || item.coverUrl) return false;
    const k = item.id + '\u0001' + blob.size;
    if (!verdicts.has(k)) {
      verdicts.set(k, toBitmap(blob).then((img) => {
        const c = canvas(240, 240 * img.naturalHeight / (img.naturalWidth || 240));
        const g = c.getContext('2d', { willReadFrequently: true });
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        return looksLikeText(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      }).catch(() => false));
    }
    return verdicts.get(k);
  }

  /* The hook other apps use to hand art back: FileCraftArt.set(item, 'back', blob, 'made in …', { source: 'generated' }).
     meta: { source: a key of FLAGS, link: where it was found, auto: picked without asking }. */
  async function record(item, face, blob, credit, meta, cut) {
    const m = meta || {};
    const out = { blob: await normalise(blob, ...(cut || [])), credit: credit || '', source: FLAGS[m.source] ? m.source : 'unknown' };
    if (m.link) out.link = String(m.link);
    if (m.auto) out.auto = true;
    await Store.put('covers', key(item, face), out);
    await Store.del('covers', flagKey(item, face));
  }
  async function set(item, face, blob, credit, meta) {
    if (!FACES.includes(face)) throw new Error('Art faces are front, spine and back.');
    if (blob) await record(item, face, blob, credit, meta);
    else {
      await Store.del('covers', key(item, face));
      await Store.del('covers', flagKey(item, face));
    }
    changed(item);
  }
  async function setWrap(item, blob, credit, meta) {
    let size = [0, 0];
    try { const img = await toBitmap(blob); size = [img.naturalWidth || img.width || 0, img.naturalHeight || img.height || 0]; } catch (e) { /* record() reports a bad picture */ }
    const parts = jacketCuts(geom(item), size[0], size[1]);
    for (const face of FACES) await record(item, face, blob, credit || '', meta || { source: 'attached' }, parts[face]);
    changed(item);
    return parts;
  }

  const spineName = (item) => (root.FileCraftLibCore ? root.FileCraftLibCore.spineTitle(item.title) : String(item.title || ''));

  /* ---------- the edge trick (2027-01-01) ----------
     A paperback (or any book without a wrap) often has only its front. Its cover is one sheet folded round the
     spine, so the left edge of the front is what carries on round the fold: the leftmost 3 columns of pixels are
     stretched across the spine and the back. A white scan margin (up to 3% of the width) is skipped first.
     Returns { img, x0, n, ink } or null; ink is the title colour that reads best on that edge. */
  const edgeCache = new Map();
  function edgeOf(item) {
    const k = key(item, 'front');
    if (!edgeCache.has(k)) edgeCache.set(k, (async () => {
      const blob = await get(item, 'front').catch(() => null);
      if (!blob) return null;
      const img = await toBitmap(blob);
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      if (!iw || !ih) return null;
      const probe = canvas(Math.max(4, Math.ceil(iw * 0.03) + 3), 64);
      const px = probe.getContext('2d');
      px.drawImage(img, 0, 0, probe.width, ih, 0, 0, probe.width, 64);
      const d = px.getImageData(0, 0, probe.width, 64).data;
      const col = (cx) => { let sum = 0, lo = 255, hi = 0; for (let y = 0; y < 64; y++) { const i = (y * probe.width + cx) * 4, v = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += v; lo = Math.min(lo, v); hi = Math.max(hi, v); } return { mean: sum / 64, spread: hi - lo }; };
      let x0 = 0;
      while (x0 < probe.width - 3) { const c = col(x0); if (!(c.mean > 238 && c.spread < 18)) break; x0++; }   /* a flat near-white column is scan margin */
      let lum = 0; for (let cx = x0; cx < x0 + 3; cx++) lum += col(cx).mean; lum /= 3;
      return { img, x0: Math.round(x0 * iw / probe.width), n: Math.max(2, Math.min(3, iw)), ink: lum > 150 ? '#1b1f24' : '#f7f3ea' };
    })().catch(() => null));
    return edgeCache.get(k);
  }
  /* Paints the edge onto a canvas context: stretched, with a soft shade at the fold(s). */
  function drawEdge(x, e, w, h, face) {
    const ih = e.img.naturalHeight || e.img.height;
    x.drawImage(e.img, e.x0, 0, e.n, ih, 0, 0, w, h);
    const gr = x.createLinearGradient(0, 0, w, 0);
    if (face === 'spine') { gr.addColorStop(0, 'rgba(0,0,0,.22)'); gr.addColorStop(0.12, 'rgba(0,0,0,0)'); gr.addColorStop(0.88, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.22)'); }
    else { gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.96, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.18)'); }
    x.fillStyle = gr; x.fillRect(0, 0, w, h);
  }

  /* Hard 1-pixel (or r-pixel) ring around whatever is drawn on layer: every pixel within r (square, 8-way) of a
     glyph pixel (alpha ≥ 50%) that is not itself a glyph pixel is painted solid colour onto ctx. No anti-aliasing. */
  function ringUnder(ctx, layer, colour, r) {
    const w = layer.width, h = layer.height;
    const src = layer.getContext('2d').getImageData(0, 0, w, h).data;
    const on = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) on[i] = src[i * 4 + 3] >= 128 ? 1 : 0;
    const hz = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 0; for (let d = -r; d <= r && !v; d++) { const xx = x + d; if (xx >= 0 && xx < w && on[y * w + xx]) v = 1; }
      hz[y * w + x] = v;
    }
    const m = /^#?([0-9a-f]{1,2})([0-9a-f]{1,2})([0-9a-f]{1,2})$/i.exec(colour.length === 4 ? '#' + colour[1] + colour[1] + colour[2] + colour[2] + colour[3] + colour[3] : colour);
    const rgb = m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [255, 255, 255];
    const out = ctx.createImageData(w, h), o = out.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (on[i]) continue;
      let v = 0; for (let d = -r; d <= r && !v; d++) { const yy = y + d; if (yy >= 0 && yy < h && hz[yy * w + x]) v = 1; }
      if (v) { o[i * 4] = rgb[0]; o[i * 4 + 1] = rgb[1]; o[i * 4 + 2] = rgb[2]; o[i * 4 + 3] = 255; }
    }
    const ring = canvas(w, h); ring.getContext('2d').putImageData(out, 0, 0);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(ring, 0, 0); ctx.restore();
  }

  /* ---------- stand-ins, so every item has all three faces ---------- */
  function drawStandIn(item, face, height, width, edge, outlinePx) {
    const g = geom(item);
    const s = height / g.h;
    const c = canvas(width || (face === 'spine' ? g.spine : g.w) * s, height);
    const x = c.getContext('2d');
    if (edge && face !== 'front') drawEdge(x, edge, c.width, c.height, face);
    else { x.fillStyle = colourFor(item.series || item.album || item.title); x.fillRect(0, 0, c.width, c.height); }
    /* The lettering is drawn on its own layer, then given a pixel-exact outline: the glyphs grown by exactly
       outlinePx on every side (8 directions), hard-edged with no blur, in the opposite colour (black letters: white
       ring, white letters: black ring), like a bitmap font outline. Saved artwork: 1 px; screen previews (drawn at
       2×): 2 px = 1 screen pixel. */
    const lay = canvas(c.width, c.height), t = lay.getContext('2d');
    t.fillStyle = edge && face !== 'front' ? edge.ink : '#f4efe4';
    t.strokeStyle = outlineFor(t.fillStyle);
    t.lineJoin = 'round';
    t.textBaseline = 'middle';
    const say = (s, px, py, max) => { if (max) t.fillText(s, px, py, max); else t.fillText(s, px, py); };
    const who = item.artist || item.author || '';
    if (face === 'spine') {
      const size = Math.max(10, Math.min(c.width * 0.62, height * 0.09));   // big, bold lettering: the spine is mostly title
      const font = (n) => '800 ' + n + 'px system-ui, "Segoe UI", sans-serif';
      const fit = spineLines(spineName(item), height * 0.92, (str, n) => { t.font = font(n); return t.measureText(str).width; }, [size, size * 0.9, size * 0.8]);
      t.translate(c.width / 2, 0);
      t.rotate(Math.PI / 2);
      t.font = font(fit.size).replace('600 ', '800 ');
      fit.lines.forEach((line, i) => say(line, height * 0.04, (i - (fit.lines.length - 1) / 2) * fit.size * 1.2, undefined, fit.size));
    } else {
      t.textAlign = 'center';
      t.font = '600 ' + Math.round(height * 0.055) + 'px system-ui, sans-serif';
      say(item.title, c.width / 2, height * (face === 'front' ? 0.3 : 0.12), c.width * 0.86, height * 0.055);
      t.font = Math.round(height * 0.04) + 'px system-ui, sans-serif';
      if (who) say(who, c.width / 2, height * (face === 'front' ? 0.4 : 0.2), c.width * 0.86, height * 0.04);
    }
    /* the ring is for spines only */
    if (outlineOn() && face === 'spine') ringUnder(x, lay, outlineFor(t.fillStyle), outlinePx || (height >= 1000 ? 1 : 2));
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.drawImage(lay, 0, 0);
    return c;
  }
  const standIns = new Map();
  function standInUrl(item, face, size) {
    const height = size ? size.h * 2 : face === 'spine' ? 480 : 640;
    const width = size ? size.w * 2 : 0;
    const k = key(item, face) + '|' + item.title + '|' + width + 'x' + height;
    if (!standIns.has(k)) standIns.set(k, drawStandIn(item, face, height, width).toDataURL('image/png')   /* png: keeps the hard outline pixels crisp */);
    return standIns.get(k);
  }

  /* A face painted onto a node: a stand-in at once, the real art when it is found. */
  function paint(node, item, face, size) {
    node.style.backgroundImage = 'url("' + standInUrl(item, face, size) + '")';
    urlFor(item, face).then(async (url) => {
      if (url) { node.style.backgroundImage = 'url("' + url + '")'; node.classList.add('has-art'); return; }
      if (face === 'front') return;
      const e = await edgeOf(item);   /* no spine or back picture, but a front: carry its left edge round */
      if (!e) return;
      const height = size ? size.h * 2 : face === 'spine' ? 480 : 640;
      node.style.backgroundImage = 'url("' + drawStandIn(item, face, height, size ? size.w * 2 : 0, e).toDataURL('image/jpeg', 0.88) + '")';
      node.classList.add('edge-art');
      node.title = 'Made from the front cover’s left edge (its 3 leftmost pixel columns), as a paperback’s cover folds round. Load or find a real ' + face + ' to replace it.';
    });
  }

  /* One spine on the shelf: the title on two lines, the format always in the same place at the foot.
     A found spine picture replaces the title, never the format label. */
  let ruler = null;
  function spine(item, label, onclick, formats) {
    const g = geom(item);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lib-spine';
    const who = item.artist || item.author || '';
    const list = (formats && formats.length ? formats : [item.ext]).filter(Boolean).map((f) => String(f).toUpperCase());
    b.title = label + (who ? ' · ' + who : '');
    b.setAttribute('aria-label', b.title + (list.length ? ' · ' + list.join(', ') : ''));
    const size = { w: Math.max(46, Math.round(g.spine * 2)), h: Math.max(200, Math.min(280, Math.round(g.h * 0.95))) };
    b.style.width = size.w + 'px';
    b.style.height = size.h + 'px';
    b.style.backgroundColor = colourFor(item.series || item.album || item.title);
    b.addEventListener('click', onclick);

    const feet = list.slice(0, 3);
    ruler = ruler || canvas(1, 1).getContext('2d');
    const room = size.h - feet.length * 18 - 14;
    const fit = spineLines(spineName(item), room, (t, n) => { ruler.font = '600 ' + n + 'px system-ui, "Segoe UI", sans-serif'; return ruler.measureText(t).width; });
    const title = el('span', 'lib-spine-title');
    title.style.fontSize = fit.size + 'px';
    const second = fit.lines.length === 1 && who && ruler.measureText(who).width <= room ? who : '';
    for (const line of fit.lines) title.append(el('span', '', line));
    if (second) title.append(el('span', 'lib-spine-who', second));
    const foot = el('span', 'lib-spine-foot');
    for (const f of feet) foot.append(el('span', 'lib-spine-fmt fmt-' + f.toLowerCase().replace(/[^a-z0-9]/g, ''), f.slice(0, 5)));
    b.append(title, foot);
    urlFor(item, 'spine').then(async (url) => {
      if (url) { b.style.backgroundImage = 'url("' + url + '")'; b.classList.add('has-art'); return; }
      const e = await edgeOf(item);   /* front only: the spine carries on from the front's left edge, title kept readable */
      if (!e) return;
      const c = canvas(size.w, size.h);
      drawEdge(c.getContext('2d'), e, size.w, size.h, 'spine');
      b.style.backgroundImage = 'url("' + c.toDataURL('image/jpeg', 0.88) + '")';
      b.style.color = e.ink;
      b.style.setProperty('--spine-line', outlineFor(e.ink));
      b.classList.add('edge-art');
    });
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
  function pickImage(then, accept) {
    const input = el('input');
    input.type = 'file';
    input.accept = accept || 'image/*';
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
    const art = {};
    const edge = await edgeOf(item);   /* front only: spine and back carry on from its left edge, as on a real paperback */
    for (const face of FACES) {
      const real = await get(item, face);
      const blob = real || await toBlob(drawStandIn(item, face, 1400, 0, face === 'front' ? null : edge));
      const jpeg = blob.type === 'image/jpeg' ? blob : await normalise(blob);
      files.push({ name: name + '.' + face + '.jpg', data: new Uint8Array(await jpeg.arrayBuffer()) });
      const own = await chosen(item, face);
      art[face] = {
        source: real ? await flagOf(item, face) : edge && face !== 'front' ? 'front edge' : 'generated', standIn: !real, edge: !real && !!edge && face !== 'front',
        credit: (own && own.credit) || '', link: (own && own.link) || '', auto: !!(own && own.auto),
      };
    }
    const info = { title: item.title, author: item.author || '', year: item.year || '', binding: g.binding || '', mm: [g.w, g.h, g.spine], art };
    files.push({ name: name + '.json', data: new TextEncoder().encode(JSON.stringify(info, null, 1)) });
    const zip = await root.FileCraftZip.make(files);
    const url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
    const a = el('a');
    a.href = url;
    a.download = name + '.art.zip';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  /* Reads an export back, keeping each picture's source. Stand-ins are left out: they are drawn anyway. */
  async function importArt(item, file) {
    const zip = await root.FileCraftArchive.zip(file);
    const entry = zip.entries.find((e) => /\.json$/i.test(e.name));
    let info = {};
    try { info = entry ? JSON.parse(new TextDecoder().decode(await zip.read(entry))) : {}; } catch (e) { /* the pictures still load */ }
    let loaded = 0;
    for (const face of FACES) {
      const picture = zip.entries.find((e) => e.name.toLowerCase().endsWith('.' + face + '.jpg'));
      const about = (info.art && info.art[face]) || {};
      if (!picture || about.standIn) continue;
      await record(item, face, new Blob([await zip.read(picture)], { type: 'image/jpeg' }), String(about.credit || ''), about);
      loaded++;
    }
    if (!loaded) throw new Error('That file holds no exported pictures.');
    changed(item);
    return loaded;
  }

  function openCase(item) {
    let g = geom(item);
    const d = el('dialog', 'lib-dialog lib-case');
    const stage = el('div', 'lib-stage');
    const status = el('p', 'lib-facts');
    status.setAttribute('role', 'status');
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
      drawFlag().catch((e) => say(e.message));
    }

    /* Says what the picture shown is, lets it be corrected, and offers a page that was passed over. */
    const about = el('div', 'lib-flag');
    let asked = 0;
    async function drawFlag() {
      const mine = ++asked, where = FACES.includes(view) ? view : 'front';
      const flag = await flagOf(item, where);
      const own = await chosen(item, where);
      const page = where === 'front' && !own ? await Sources.cachedCover(item) : null;
      const passed = page && await isTextPage(item, page);
      if (mine !== asked) return;
      const pick = el('select');
      for (const [value, label] of Object.entries(FLAGS)) {
        const o = el('option', null, label);
        o.value = value;
        pick.append(o);
      }
      pick.value = flag;
      pick.addEventListener('change', () => guard(async () => { await setFlag(item, where, pick.value); draw(); }));
      const label = el('label', null, 'This ' + where + ' is ');
      label.append(pick);
      about.replaceChildren(label);
      if (own && /^https?:\/\//i.test(own.link || '')) {
        const a = el('a', null, 'Where it was found');
        a.href = own.link;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        about.append(a);
      }
      if (passed) {
        about.append(el('span', 'lib-facts', 'The first page is mostly text, so a made cover is shown instead.'),
          button('Use the page anyway', () => guard(async () => { await set(item, 'front', page, 'first page of the file', { source: 'original' }); draw(); })));
      }
    }

    const tabs = el('div', 'lib-tabs');
    for (const [id, label] of [['front', 'Front'], ['spine', 'Spine'], ['back', 'Back'], ['wrap', 'Wrap'], ['standing', 'Standing']]) {
      const b = button(label, () => { view = id; draw(); });
      b.dataset.view = id;
      tabs.append(b);
    }

    const target = () => (FACES.includes(view) ? view : 'front');
    const sizeLine = el('p', 'lib-facts');
    const sized = () => { sizeLine.textContent = g.label + ' · ' + g.w + ' × ' + g.h + ' mm · spine ' + g.spine + ' mm'; };
    sized();

    /* book binding: hardback or a paperback trim; changes the size and spine width, so the wrap cuts follow */
    if (g.kind === 'book') {
      const pick = el('select');
      pick.title = 'Binding and trim size: a hardback’s boards stand out past the pages; a paperback is one card cover cut flush with the pages, square all round';
      for (const [id, b] of Object.entries(BINDINGS)) { const o = el('option', null, b.label); o.value = id; pick.append(o); }
      pick.value = g.binding;
      pick.addEventListener('change', () => guard(async () => {
        item.binding = pick.value;
        if (root.FileCraftLibStore) await root.FileCraftLibStore.putItems([item]);
        g = geom(item); sized(); draw(); say('Binding: ' + BINDINGS[item.binding].label + ' · spine ' + g.spine + ' mm.');
      }));
      const label = el('label', 'lib-facts', 'Binding ');
      label.append(pick);
      tabs.append(label);
    }

    /* One toolbar, full width: what this face is, then find / make / load / share, each with a small icon and a hover tip. */
    const tool = (icon, label, tip, fn) => { const b = button('', fn, 'lib-tool'); b.append(el('span', 'lib-tool-i', icon), el('span', null, label)); b.title = tip; return b; };
    const group = (...kids) => { const g2 = el('div', 'lib-tool-group'); g2.append(...kids); return g2; };
    const makeBackSpine = () => guard(async () => {
      const edge = await edgeOf(item);
      let made = 0;
      for (const face of ['back', 'spine']) {
        if (await get(item, face)) continue;   // a real back or spine stays
        await set(item, face, await toBlob(drawStandIn(item, face, 1400, 0, edge)), 'made from the front in FileCraft', { source: 'generated' });
        made++;
      }
      view = 'wrap'; draw();
      say(made ? 'Made the ' + (made > 1 ? 'back and spine' : 'missing face') + ' from the front’s colours and title. Load or find a picture to replace either.' : 'This book already has its own back and spine.');
      autoSend();
    });
    /* a full wrap made or changed here goes to ClipArtCraft by itself once FileCraft has its key (quietly) */
    let sendTimer = 0;
    const autoSend = () => { clearTimeout(sendTimer); sendTimer = setTimeout(() => sendToClipart(item, { quiet: true }).then((r) => say('Saved the full wrap to ClipArtCraft' + (r.updated ? ' (updated)' : '') + ', private, in Book covers and spines.')).catch(() => { /* no key yet: the button asks */ }), 1500); };
    const sendNow = () => guard(async () => { say('Sending the full wrap and its details to ClipArtCraft…'); const r = await sendToClipart(item); say((r.updated ? 'Updated' : 'Saved') + ' in ClipArtCraft › Book covers and spines (private: only you see it), with title, author, ISBN and Dewey.'); });
    const actions = el('div', 'lib-art-bar');
    actions.append(
      about,
      group(
        tool('🔍', 'Find art', 'Search every ticked site for this ' + 'face (front, back, spine or a full wrap)', () => guard(async () => { find.open = true; finder.node.scrollIntoView({ block: 'nearest' }); await finder.search(); })),
        tool('✨', 'Make back + spine', 'Generator: make a back and a spine from the front (its edge colours and the title), for books that have only a front. Real pictures are kept.', makeBackSpine)),
      group(
        tool('🖼', 'Load', 'Load a picture from this computer onto the face shown', () => pickImage((f) => guard(async () => { const where = target(); await set(item, where, f, f.name, { source: 'attached' }); draw(); say('Saved as the ' + where + '.'); }))),
        tool('📖', 'Full wrap', 'Load one flat picture of the whole cover (back, spine, front); it is cut into the three', () => pickImage((f) => guard(async () => { await setWrap(item, f); view = 'wrap'; draw(); say('Cut into back, spine and front.'); autoSend(); }))),
        tool('✕', 'Remove', 'Remove your picture from the face shown (the original or a made one shows again)', () => guard(async () => { const where = target(); await set(item, where, null); draw(); say('Removed your ' + where + ' picture.'); }))),
      group(
        tool('⇪', 'Export', 'Save front, spine and back with their sources as one .art.zip for ABDGCraft', () => guard(() => exportArt(item))),
        tool('☁', 'ClipArtCraft', 'Save the full wrap (back, spine, front) with title, author, ISBN and Dewey to ClipArtCraft › Book covers and spines, private to you (ABDGCraft and every Craft app find it there)', sendNow),
        tool('⇩', 'Import', 'Load an .art.zip made by Export (or by ABDGCraft)', () => pickImage((f) => guard(async () => { const n = await importArt(item, f); view = n > 1 ? 'wrap' : 'front'; draw(); say('Loaded ' + n + (n > 1 ? ' pictures.' : ' picture.')); }), '.zip'))));

    const finder = root.FileCraftFind.panel({
      item, say, target, wrap: true,
      /* a found full wrap (flat dust jacket) is cut into back, spine and front; anything else goes on the chosen face */
      use: async (blob, credit, meta) => { if (meta && meta.wrap) { await setWrap(item, blob, credit, meta); view = 'wrap'; } else await set(item, target(), blob, credit, meta); draw(); autoSend(); },
    });
    const find = el('details', 'lib-sources');
    find.append(el('summary', null, 'Find artwork'), finder.node);
    root.FileCraftFind.listen(d, () => finder);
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

    /* The long lists fold away: clip-art makers and the hand-search places sit in one closed section. */
    const more = el('details', 'lib-sources lib-places');
    more.append(el('summary', null, 'More places to look (clip art, covers, bindings)'), links, ...sources);
    const foot = el('div', 'lib-dialog-foot');
    foot.append(button('Close', () => d.close()));
    d.append(el('h3', null, item.title), sizeLine,
      tabs, stage, actions, status, find, more, foot);
    d.addEventListener('close', () => d.remove());
    (document.querySelector('.lib') || document.body).append(d);
    draw();
    if (window.FileCraftWindow) window.FileCraftWindow.dress(d);
    d.showModal();
  }

  Core.registerAction({ id: 'art', label: 'Covers and spine', order: 40, test: () => true, run: async (item) => openCase(item) });

  /* ---------- the whole book as one picture, kept in ClipArtCraft ---------- */
  /* One flat picture: back | spine | front at the book's true proportions, real pictures where there are any,
     the generator's back and spine (carried on from the front's edge) where not. */
  async function flatWrap(item, H) {
    H = H || 1600;
    const g = geom(item), edge = await edgeOf(item);
    const wf = Math.round(H * g.w / g.h), ws = Math.max(6, Math.round(H * g.spine / g.h));
    const c = canvas(2 * wf + ws, H), x = c.getContext('2d');
    const at = { back: [0, wf], spine: [wf, ws], front: [wf + ws, wf] };
    const faces = {};
    for (const face of ['back', 'spine', 'front']) {
      const real = await get(item, face);
      const [x0, w] = at[face];
      if (real) { const bmp = await createImageBitmap(real); x.drawImage(bmp, x0, 0, w, H); if (bmp.close) bmp.close(); }
      else x.drawImage(drawStandIn(item, face, H, w, face === 'front' ? null : edge), x0, 0, w, H);
      faces[face] = real ? String((await flagOf(item, face)) || 'picture') : edge && face !== 'front' ? 'made from the front edge' : 'generated';
    }
    return { canvas: c, faces, px: { face: wf, spine: ws, height: H }, mm: [g.w, g.h, g.spine], binding: g.binding || '' };
  }
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  const sha256 = async (data) => hex(await crypto.subtle.digest('SHA-256', data));
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(s); };
  /* The ClipArtCraft connection every Craft app on this site shares (kept by ClipArtCraft), else the one beside this app. */
  function sharedClipart() {
    return new Promise((ok) => {
      let r;
      try { r = indexedDB.open('craft-clipart'); } catch (e) { ok({}); return; }
      r.onupgradeneeded = () => { try { r.transaction.abort(); } catch (e) { /* not there: leave it to ClipArtCraft */ } };
      r.onerror = () => ok({});
      r.onsuccess = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('meta')) { d.close(); ok({}); return; }
        const t = d.transaction('meta', 'readonly'), s = t.objectStore('meta'), out = {};
        s.get('server').onsuccess = (e) => { out.server = e.target.result || ''; };
        s.get('serverKey').onsuccess = (e) => { out.key = e.target.result || ''; };
        t.oncomplete = () => { d.close(); ok(out); };
        t.onerror = () => { d.close(); ok(out); };
      };
    });
  }
  const tidyUrl = (u) => String(u || '').trim().replace(/\/+$/, '');
  async function clipartConn(ask) {
    const shared = await sharedClipart();
    const tries = [tidyUrl(localStorage.getItem('fc-clipart-server')), tidyUrl(shared.server)];
    if (/^https?:$/.test(location.protocol)) tries.push(tidyUrl(new URL('../clipartcraft/server/clipart-server.php', location.href).href));
    let server = '';
    for (const u of tries.filter(Boolean)) {
      try { const j = await (await fetch(u + '/api/info', { cache: 'no-store' })).json(); if (j && j.server) { server = u; break; } } catch (e) { /* next */ }
    }
    if (!server) throw new Error('No ClipArtCraft server answers here. Open ClipArtCraft once on this site, or set its address.');
    const h = {};
    try { const acct = JSON.parse(localStorage.getItem('craft-account') || 'null'); if (acct && acct.token) h['x-craft-token'] = acct.token; } catch (e) { /* no login */ }
    let key = (tidyUrl(shared.server) === server && shared.key) || localStorage.getItem('fc-clipart-key') || '';
    if (!key && !h['x-craft-token'] && ask) {
      key = (window.prompt('ClipArtCraft key (from its setup page), so FileCraft may save to ' + server + ':') || '').trim();
      if (key) localStorage.setItem('fc-clipart-key', key);
    }
    if (key) h['x-craft-key'] = key;
    return { server, headers: h, canWrite: !!(key || h['x-craft-token']) };
  }
  /* Sends the book's full wrap to ClipArtCraft with its details, as a private item (only you see it: publisher
     art from your own books is never shown to guests). Sent once, updated after: one item per book. */
  async function sendToClipart(item, opts) {
    const o = opts || {};
    const conn = await clipartConn(!o.quiet);
    if (!conn.canWrite) throw new Error('FileCraft has no ClipArtCraft key yet. Press ⇪ ClipArtCraft once to give it.');
    const Cat = root.FileCraftCatalogue;
    if (Cat && Cat.details) { try { await Cat.details(item); } catch (e) { /* what is known still goes */ } }
    const w = await flatWrap(item, 1600);
    const jpeg = await new Promise((ok) => w.canvas.toBlob(ok, 'image/jpeg', 0.9));
    const bytes = new Uint8Array(await jpeg.arrayBuffer());
    const hash = await sha256(bytes);
    const isbn = String(item.isbn || '').replace(/[^0-9Xx]/g, '');
    const id = isbn ? 'isbn' + isbn : 'fc' + (await sha256(new TextEncoder().encode(root.FileCraftLibSources.stateKey(item)))).slice(0, 16);
    const tag = 'fcbook' + id.toLowerCase();
    const title = String(item.title || 'Untitled').trim(), author = String(item.author || '').trim();
    const info = { format: 'fc-book-wrap', v: 1, id, title, author, isbn, year: String(item.year || ''), publisher: String(item.publisher || ''),
      dewey: String(item.dewey || ''), deweySource: String(item.deweySource || ''), shelf: item.shelf || 'books', binding: w.binding, mm: w.mm, px: w.px, faces: w.faces, layout: 'back|spine|front', made: new Date().toISOString() };
    const owner = (() => { try { const A = root.CraftAccount; const u = A && A.user && A.user(); return (u && (u.name || u.user)) || ''; } catch (e) { return ''; } })();
    const body = {
      type: 'clipart', name: title + (author ? ' — ' + author : ''), category: 'Book covers and spines', form: 'box art', kind: 'colour',
      tags: [tag, 'book cover', 'spine', 'full wrap', 'private', author, isbn && 'isbn ' + isbn, item.dewey && 'dewey ' + item.dewey].filter(Boolean),
      description: 'Full wrap (back | spine | front) of “' + title + '”' + (author ? ' by ' + author : '') + (isbn ? ', ISBN ' + isbn : '') + (item.dewey ? ', Dewey ' + item.dewey : '') + '. Spine ' + w.mm[2] + ' mm of ' + w.mm[0] + ' × ' + w.mm[1] + ' mm. From FileCraft.',
      source: 'FileCraft', author, licence: 'Publisher’s cover art from your own book: private, not for sharing or selling', hash,
      privacy: 'me', owner, width: w.canvas.width, height: w.canvas.height,
      facets: { app: 'filecraft', part: 'artwork', subject: 'books', art: 'image', set: 'Book covers and spines' },
      meta: { filecraft: info }, png: b64(bytes), pngExt: 'jpg',
    };
    const found = await (await fetch(conn.server + '/api/items?q=' + encodeURIComponent(tag) + '&limit=5', { headers: conn.headers })).json().catch(() => ({}));
    const old = ((found && found.items) || []).find((it) => (it.tags || []).includes(tag));
    const res = await fetch(conn.server + '/api/items' + (old ? '/' + encodeURIComponent(old.id) : ''), {
      method: old ? 'PATCH' : 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, conn.headers), body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error('ClipArtCraft said: ' + (out.error || 'HTTP ' + res.status));
    return { updated: !!old, item: out.item || out, server: conn.server };
  }

  root.FileCraftArt = { get, own: chosen, set, setWrap, flatWrap, sendToClipart, flagOf, setFlag, isTextPage, geom, paint, spine, finders, open: openCase };
})(typeof window !== 'undefined' ? window : globalThis);
