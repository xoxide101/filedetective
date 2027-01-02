/* Dewey Decimal numbers for Library items. The number comes from the file's own details, an ISBN
   lookup the person starts, their own typing, or a guess that is always labelled as one. Nothing is
   sent without a button press, and no file is renamed or moved.
   API: window.FileCraftCatalogue */
(function (root) {
  'use strict';

  const need = (global, file) => root[global] || (typeof require === 'function' ? require(file) : null);

  const CLASSES = [
    ['000', 'Computers, information and general works'], ['100', 'Philosophy and psychology'], ['200', 'Religion'],
    ['300', 'Social sciences'], ['400', 'Language'], ['500', 'Science'], ['600', 'Technology'],
    ['700', 'Arts and recreation'], ['800', 'Literature'], ['900', 'History and geography'],
  ];

  /* "005.13/3" and "813/.54" are written with prime marks; "[Fic]" is not a number. */
  function cleanDdc(value) {
    const m = /^\s*(\d{3}(?:\.\d+)?)(?![\d])/.exec(String(value == null ? '' : value).replace(/[/'’]/g, ''));
    return m ? m[1] : '';
  }
  const classOf = (ddc) => { const n = cleanDdc(ddc); return n ? n[0] + '00' : ''; };
  const className = (cls) => { const hit = CLASSES.find((c) => c[0] === cls); return hit ? hit[0] + ' ' + hit[1] : 'Unclassified'; };
  const firstDdc = (list) => [].concat(list || []).map(cleanDdc).find(Boolean) || '';

  const isbnClean = (s) => need('FileCraftFindModel', './find.js').isbnClean(s);

  /* An ISBN written in a file name, or in a PDF's XMP details. Only a valid check digit counts. */
  function findIsbn(text) {
    const re = /(?:97[89][- ]?(?:\d[- ]?){9}\d|(?:isbn(?:1[03])?[-_: ]*)(?:\d[- ]?){9}[\dXx])(?!\d)/gi;
    for (const m of String(text || '').match(re) || []) {
      const isbn = isbnClean(m.replace(/^isbn(1[03](?=\D))?[-_: ]*/i, ''));
      if (isbn) return isbn;
    }
    return '';
  }

  /* Words in the title or folder names that point at one class. Deliberately short: it only guesses. */
  const HINTS = [
    ['005.13', /\b(programming|javascript|python|java|c\+\+|coding|software)\b/i], ['004', /\b(computers?|computing)\b/i],
    ['150', /\bpsychology\b/i], ['100', /\bphilosophy\b/i], ['200', /\b(religion|bible|theology|buddhism|islam)\b/i],
    ['330', /\b(economics|finance|investing)\b/i], ['340', /\blaw\b/i], ['370', /\b(education|teaching)\b/i],
    ['400', /\b(grammar|dictionary|language)\b/i], ['510', /\b(math|maths|mathematics|algebra|calculus|geometry)\b/i],
    ['520', /\bastronomy\b/i], ['530', /\bphysics\b/i], ['540', /\bchemistry\b/i], ['570', /\bbiology\b/i],
    ['610', /\b(medicine|medical|health|anatomy|nursing)\b/i], ['641.5', /\b(cook(ing|book|ery)?|recipes?|baking)\b/i],
    ['650', /\b(business|marketing|management)\b/i], ['620', /\b(engineering|electronics)\b/i],
    ['745.61', /\b(calligraphy|hand ?lettering|lettering)\b/i], ['741.5', /\b(comics?|manga|graphic novels?)\b/i], ['743', /\b(drawing|sketching)\b/i],
    ['780', /\b(music|guitar|piano)\b/i], ['770', /\bphotography\b/i], ['796', /\bsports?\b/i],
    ['910', /\b(travel|atlas|geography)\b/i], ['920', /\b(biography|autobiography|memoirs?)\b/i], ['900', /\bhistory\b/i],
    ['800', /\b(fiction|novels?|poetry|poems|plays|literature|fantasy|thrillers?|mystery|romance|sci-?fi)\b/i],
  ];
  function guessDdc(item) {
    for (const text of [item.title, item.path]) {
      const hit = HINTS.find((h) => h[1].test(String(text || '').replace(/[_]+/g, ' ')));
      if (hit) return hit[0];
    }
    return '';
  }

  /* A number the person typed wins, then the file's own, then a lookup, then a guess. */
  function numberFor(item, saved) {
    const s = saved || {};
    if (s.typed && cleanDdc(s.typed)) return { ddc: cleanDdc(s.typed), source: 'typed' };
    if (cleanDdc(item.ddc)) return { ddc: cleanDdc(item.ddc), source: 'file' };
    if (cleanDdc(s.fromFile)) return { ddc: cleanDdc(s.fromFile), source: 'file' };
    if (cleanDdc(s.found)) return { ddc: cleanDdc(s.found), source: 'isbn', where: s.where };
    if (cleanDdc(s.guess)) return { ddc: cleanDdc(s.guess), source: 'guessed' };
    return { ddc: '', source: '' };
  }
  const describe = (n) => (!n.ddc ? 'No number yet (unclassified).'
    : n.ddc + ' · ' + className(classOf(n.ddc)) + ' · ' + { typed: 'typed by you', file: 'from the file', isbn: 'from its ISBN' + (n.where ? ' (' + n.where + ')' : ''), guessed: 'GUESSED from the name' }[n.source]);

  /* Set on each item so the Library can sort and group by it. */
  function apply(item, saved) {
    /* details read from the book or found by its ISBN fill what the scan did not know */
    const s = saved || {};
    if (!item.author && s.author) item.author = s.author;
    if (!item.isbn && s.isbn) item.isbn = s.isbn;
    if (!item.year && s.year) item.year = s.year;
    if (!item.publisher && s.publisher) item.publisher = s.publisher;
    const n = numberFor(item, saved);
    item.dewey = n.ddc;
    item.deweySource = n.source;
    item.deweyWhere = n.where || '';
    if (s.lcc) item.lcc = s.lcc;
    if (s.bisac) item.bisac = s.bisac;
    if (s.lcsh) item.lcsh = s.lcsh;
    if (s.section) item.section = s.section;
    /* Subject, for browsing: the Library of Congress subject (BISAC, then the subject heading), else the Dewey class. */
    const nice = (b) => String(b).split(/\s*\/\s*/).map((p, i) => (i ? p : p.charAt(0) + p.slice(1).toLowerCase())).join(' › ');
    item.subject = item.bisac && item.bisac.length ? nice(item.bisac[0]) : item.lcsh && item.lcsh.length ? item.lcsh[0]
      : n.ddc && n.source !== 'guessed' ? className(classOf(n.ddc)) : '';
    const Sec = root.FileCraftSections;
    if (Sec) { const sec = Sec.sectionOf(item); item.sectionId = sec.id; item.sectionName = sec.name; item.sectionWhy = sec.why; }
    return item;
  }

  /* The rest of a Library of Congress (MODS) record: call number, subject headings, BISAC subjects, author, publisher, year. */
  const decodeXml = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  function modsRecord(xml) {
    const x = String(xml || '');
    const one = (re) => { const m = re.exec(x); return m ? decodeXml(m[1]).trim() : ''; };
    const topics = (auth) => Array.from(x.matchAll(new RegExp('<(?:mods:)?subject\\b[^>]*authority="' + auth + '"[^>]*>([\\s\\S]*?)</(?:mods:)?subject>', 'g')),
      (m) => Array.from(m[1].matchAll(/<(?:mods:)?(?:topic|geographic|genre)[^>]*>([^<]+)</g), (t) => decodeXml(t[1]).trim()).join(' -- ')).filter(Boolean);
    const who = one(/<(?:mods:)?name\b[^>]*usage="primary"[^>]*>[\s\S]*?<(?:mods:)?namePart>([^<]+)</);
    return {
      ddc: modsDdc(x),
      lcc: one(/<(?:mods:)?classification\b[^>]*authority="lcc"[^>]*>([^<]+)</),
      lcsh: Array.from(new Set(topics('lcsh'))).slice(0, 8),
      bisac: Array.from(new Set(topics('bisacsh'))).slice(0, 4),
      author: who.replace(/[,.\s]+$/, '').replace(/^([^,]+),\s*(.+)$/, '$2 $1'),
      publisher: one(/<(?:mods:)?agent>\s*<(?:mods:)?namePart>([^<]+)</).replace(/[,:;\s]+$/, '') || one(/<(?:mods:)?publisher>([^<]+)</).replace(/[,:;\s]+$/, ''),
      year: (one(/<(?:mods:)?dateIssued encoding="marc">(\d{4})</) || ''),
    };
  }
  const modsDdc = (xml) => firstDdc(Array.from(String(xml).matchAll(/<(?:mods:)?classification\b[^>]*authority="ddc"[^>]*>([^<]+)</g), (m) => m[1]));

  /* Open Library first; the Library of Congress second, which only the local server can reach. */
  async function lookup(isbn, deps) {
    const q = encodeURIComponent(isbn);
    const res = await deps.fetch('https://openlibrary.org/search.json?q=isbn:' + q + '&fields=ddc&limit=5', { headers: { Accept: 'application/json' }, referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error('openlibrary.org answered with HTTP ' + res.status + '.');
    const data = await res.json();
    const open = firstDdc([].concat(...((data && data.docs) || []).map((d) => d.ddc || [])));
    if (open) return { found: open, where: 'Open Library' };
    if (deps.congress) {
      const congress = modsDdc(await deps.congress(isbn).catch(() => ''));
      if (congress) return { found: congress, where: 'Library of Congress' };
    }
    return { found: '', where: '' };
  }

  const api = { CLASSES, cleanDdc, classOf, className, findIsbn, guessDdc, numberFor, describe, apply, modsDdc, modsRecord, lookup };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftCatalogue = api;
  if (typeof document === 'undefined') return;

  /* ---------- in the browser: saved numbers, reading the file, and the two dialogs ---------- */
  const key = (item) => 'ddc|' + root.FileCraftLibSources.stateKey(item);
  const read = (item) => root.FileCraftLibStore.get('state', key(item));
  async function save(item, patch) {
    const next = Object.assign({}, await read(item), patch);
    await root.FileCraftLibStore.put('state', key(item), next);
    apply(item, next);
    return next;
  }

  const latin = (blob) => blob.arrayBuffer().then((b) => new TextDecoder('latin1').decode(b));
  /* What the file itself says, beyond what the scan kept: an EPUB's own OPF, a PDF's XMP, the file name. */
  async function fromFile(item) {
    const out = { isbn: isbnClean(item.isbn) || findIsbn(item.name), fromFile: '' };
    if (item.ext === 'epub') {
      const arc = await root.FileCraftArchive.zip(await root.FileCraftLibSources.blobFor(item, true));
      const entry = arc.entries.find((e) => /\.opf$/i.test(e.name));
      if (entry) {
        const meta = root.FileCraftLibImports.opf(new TextDecoder().decode(await arc.read(entry)));
        out.isbn = isbnClean(meta.isbn) || out.isbn;
        out.fromFile = cleanDdc(meta.ddc);
      }
    } else if (item.ext === 'pdf' && !out.isbn) {
      const blob = await root.FileCraftLibSources.blobFor(item, true);
      const text = await latin(blob.slice(0, 131072)) + await latin(blob.slice(Math.max(131072, blob.size - 131072)));
      out.isbn = (text.match(/(?:<(?:prism|pdfx):isbn>|urn:isbn:)\s*[\d\- ]{9,20}[\dXx]/gi) || []).map((m) => isbnClean(m.replace(/^.*[>:]/, ''))).find(Boolean) || '';
    }
    return out;
  }

  /* Author, ISBN, year, publisher and Dewey for a book, all by itself: the book's own details first
     (an EPUB's OPF; a PDF's info and XMP, then the text of its first and last pages, where the copyright
     page names the ISBN), then Open Library by that ISBN for whatever is still missing (only the ISBN is sent).
     Kept with the item's saved details, so the Library, the Dewey shelves and Find art all see them. */
  async function pdfDetails(blob) {
    const lib = root.pdfjsLib;
    if (!lib || blob.size > 250 * 1024 * 1024) return {};
    try { lib.GlobalWorkerOptions.workerSrc = new URL('js/vendor/pdf.worker.min.js?v=1', location.href).href; } catch (e) { /* default */ }
    const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
    try {
      const out = {};
      try {
        const m = await doc.getMetadata();
        const info = (m && m.info) || {}, xmp = m && m.metadata;
        out.author = String(info.Author || (xmp && xmp.get && xmp.get('dc:creator')) || '').trim();
        out.title = String(info.Title || (xmp && xmp.get && xmp.get('dc:title')) || '').trim();
      } catch (e) { /* no details */ }
      const pages = [];
      for (let p = 1; p <= Math.min(8, doc.numPages); p++) pages.push(p);
      for (let p = Math.max(9, doc.numPages - 1); p <= doc.numPages; p++) pages.push(p);
      let text = '';
      for (const p of pages) {
        try { const c = await (await doc.getPage(p)).getTextContent(); text += ' ' + c.items.map((i) => i.str).join(' '); } catch (e) { /* skip page */ }
        const hit = findIsbn(text);
        if (hit) { out.isbn = hit; break; }
      }
      if (!out.year) { const y = text.match(/(?:©|copyright|\(c\))\s*(?:\D{0,20})((?:19|20)\d\d)/i); if (y) out.year = y[1]; }
      return out;
    } finally { doc.destroy(); }
  }
  async function details(item, opts) {
    const o = opts || {};
    const have = (await read(item)) || {};
    if (have.detailsAt && !o.again) return have;
    const patch = { detailsAt: Date.now() };
    let isbn = isbnClean(item.isbn) || have.isbn || findIsbn(item.name) || '';
    let author = item.author || have.author || '';
    try {
      const blob = await root.FileCraftLibSources.blobFor(item, true);
      if (item.ext === 'epub') {
        const arc = await root.FileCraftArchive.zip(blob);
        const entry = arc.entries.find((e) => /\.opf$/i.test(e.name));
        if (entry) {
          const meta = root.FileCraftLibImports.opf(new TextDecoder().decode(await arc.read(entry)));
          isbn = isbnClean(meta.isbn) || isbn;
          if (!author && meta.author) author = meta.author;
          if (meta.year) patch.year = String(meta.year);
          if (meta.title) patch.title = meta.title;
          if (cleanDdc(meta.ddc)) patch.fromFile = cleanDdc(meta.ddc);
        }
      } else if (item.ext === 'pdf') {
        const d = await pdfDetails(blob);
        isbn = isbn || d.isbn || '';
        if (!author && d.author && !/^(adobe|microsoft|user|admin|unknown)/i.test(d.author)) author = d.author;
        if (d.year) patch.year = d.year;
        if (d.title) patch.title = d.title;
      }
    } catch (e) { patch.readError = (e && e.message) || String(e); }
    /* The Library of Congress first: they hold the catalogue record, so their Dewey number wins over Open Library's. */
    if (isbn && o.online !== false && (!have.locAt || o.again)) {
      try {
        const congress = await congressRelay();
        if (congress) {
          await paced();
          const rec = modsRecord(await congress(isbn));
          patch.locAt = Date.now();
          if (cleanDdc(rec.ddc)) { patch.found = cleanDdc(rec.ddc); patch.where = 'Library of Congress'; }
          if (rec.lcc) patch.lcc = rec.lcc;
          if (rec.lcsh.length) patch.lcsh = rec.lcsh;
          if (rec.bisac.length) patch.bisac = rec.bisac;
          if (!author && rec.author) author = rec.author;
          if (!have.publisher && rec.publisher) patch.publisher = rec.publisher;
          if (!patch.year && rec.year) patch.year = rec.year;
        }
      } catch (e) { /* not reachable now: asked again next time */ }
    }
    const locDdc = patch.where === 'Library of Congress' || have.where === 'Library of Congress';
    if (isbn && (!author || (!locDdc && !cleanDdc(have.found)) || !(have.publisher || patch.publisher)) && o.online !== false) {
      try {
        await paced();   // a whole shelf in a row: about one ask a second, as Open Library asks
        const res = await fetch('https://openlibrary.org/search.json?q=isbn:' + encodeURIComponent(isbn) + '&fields=title,author_name,first_publish_year,publisher,ddc&limit=1', { headers: { Accept: 'application/json' }, referrerPolicy: 'no-referrer' });
        if (res.ok) {
          const doc = (((await res.json()) || {}).docs || [])[0];
          if (doc) {
            if (!author && doc.author_name) author = doc.author_name.slice(0, 3).join(', ');
            if (!patch.year && doc.first_publish_year) patch.year = String(doc.first_publish_year);
            if (doc.publisher && doc.publisher[0] && !patch.publisher) patch.publisher = doc.publisher[0];
            const ddc = firstDdc(doc.ddc || []);
            if (ddc && !patch.found && !cleanDdc(have.found)) { patch.found = ddc; patch.where = 'Open Library'; }
          }
        }
      } catch (e) { /* offline: the book's own details still count */ }
    }
    if (isbn) patch.isbn = isbn;
    if (author) patch.author = author;
    if (!cleanDdc(have.found) && !patch.found && !patch.fromFile && !cleanDdc(have.guess)) { const g = guessDdc(item); if (g) patch.guess = g; }
    return save(item, patch);
  }

  /* For the Save List's Text & ISBN stage: read a book's own ISBN and keep it where the Dewey dialog looks. */
  api.fromFile = fromFile; api.saved = read; api.save = save; api.details = details;

  let serverCheck = null;
  function congressRelay() {
    /* This computer's FileCraft server (the art relay), or the shared server behind api.php on the NAS (its ISBN-only look-up). */
    const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
    if (!serverCheck) serverCheck = !local && !root.FC_API_REMOTE ? Promise.resolve(false)
      : fetch('/api/health').then((r) => r.json()).then((d) => d.app === 'filecraft').catch(() => false);
    return serverCheck.then((on) => on && (async (isbn) => {
      const res = local
        ? await fetch('/api/art-ddc', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FileCraft-Library': '1' }, body: JSON.stringify({ isbn }) })
        : await fetch('/api/loc?isbn=' + encodeURIComponent(isbn));
      if (!res.ok) throw new Error('The Library of Congress look-up answered ' + res.status + '.');
      return res.text();
    }));
  }

  let nextAt = 0;
  async function paced() {
    const at = Math.max(Date.now(), nextAt);
    nextAt = at + 1100;
    await new Promise((r) => setTimeout(r, at - Date.now()));
  }
  async function search(isbn) {
    await paced();
    return lookup(isbn, { fetch: (u, o) => fetch(u, o), congress: await congressRelay() });
  }

  function el(tag, props, ...kids) {
    const n = Object.assign(document.createElement(tag), props || {});
    n.append(...kids.filter(Boolean));
    return n;
  }
  const button = (text, onclick, cls) => el('button', { type: 'button', className: 'btn sm' + (cls ? ' ' + cls : ''), textContent: text, onclick });

  function open(title, done, ...content) {
    const d = el('dialog', { className: 'lib-dialog' }, el('h3', { textContent: title }), ...content, el('div', { className: 'lib-dialog-foot' }, button('Close', () => d.close())));
    d.addEventListener('close', () => { d.remove(); done(); });
    (document.querySelector('.lib') || document.body).append(d);
    if (window.FileCraftWindow) window.FileCraftWindow.dress(d);
    d.showModal();
    return d;
  }

  /* One item: see the number and where it came from, type one, look it up or guess. */
  async function edit(item, done) {
    let saved = (await read(item)) || {};
    const file = await fromFile(item).catch(() => ({ isbn: '', fromFile: '' }));
    if (file.fromFile) saved = await save(item, { fromFile: file.fromFile });
    const now = el('p', { className: 'lib-facts' }), status = el('p', { className: 'lib-facts' });
    status.setAttribute('role', 'status');
    const show = () => { now.textContent = describe(numberFor(item, saved)); };
    const put = async (patch, text) => { saved = await save(item, patch); show(); status.textContent = text; };
    const typed = el('input', { type: 'text', value: saved.typed || '', placeholder: '005.133' });
    typed.setAttribute('aria-label', 'Dewey number');
    const isbn = el('input', { type: 'text', value: saved.isbn || file.isbn, placeholder: '9780134685991' });
    isbn.setAttribute('aria-label', 'ISBN');
    show();
    open('Dewey number: ' + item.title, done, now,
      el('label', { textContent: 'Your own number ' }, typed),
      el('div', { className: 'lib-actions' },
        button('Save number', () => {
          if (typed.value.trim() && !cleanDdc(typed.value)) status.textContent = 'A Dewey number starts with three digits, such as 641.5.';
          else put({ typed: cleanDdc(typed.value) }, typed.value.trim() ? 'Saved.' : 'Your number was removed.');
        }, 'primary'),
        button('Guess from the name', () => {
          const guess = guessDdc(item);
          if (guess) put({ guess }, 'Guessed ' + guess + '. Check it before you rely on it.');
          else status.textContent = 'Nothing in the name suggests a class.';
        })),
      el('label', { textContent: 'ISBN ' }, isbn),
      el('div', { className: 'lib-actions' }, button('Look up the ISBN', async () => {
        const clean = isbnClean(isbn.value);
        if (!clean) { status.textContent = 'That is not a valid ISBN.'; return; }
        status.textContent = 'Looking up…';
        try {
          const hit = await search(clean);
          await put({ isbn: clean, found: hit.found, where: hit.where }, hit.found ? 'Found ' + hit.found + ' at ' + hit.where + '.' : 'No Dewey number is recorded for that ISBN.');
        } catch (e) { status.textContent = e.message; }
      })),
      el('p', { className: 'lib-facts', textContent: 'Looking up sends only the ISBN to openlibrary.org (and to the Library of Congress through your local server, if Open Library has no number).' }),
      status);
  }

  /* Many items: read the files' own details first, then offer to look up the ISBNs found. */
  function batch(items, done) {
    const status = el('p', { className: 'lib-facts' }), actions = el('div', { className: 'lib-actions' });
    status.setAttribute('role', 'status');
    let stopped = false;
    const d = open('Find Dewey numbers', () => { stopped = true; done(); }, status, actions);
    (async () => {
      const wanted = [];
      let fromFiles = 0, unread = 0, none = 0;
      for (const [i, item] of items.entries()) {
        if (stopped) return;
        const saved = (await read(item)) || {};
        if (numberFor(item, saved).ddc) continue;
        status.textContent = 'Reading the files’ own details: ' + (i + 1) + ' of ' + items.length + '…';
        const file = await fromFile(item).catch(() => { unread++; return { isbn: findIsbn(item.name), fromFile: '' }; });
        if (file.fromFile) { await save(item, { fromFile: file.fromFile }); fromFiles++; }
        else if (file.isbn && saved.isbn === file.isbn && saved.where !== undefined) none++;
        else if (file.isbn) wanted.push({ item, isbn: file.isbn });
        else none++;
      }
      const summary = fromFiles + ' numbered from the files themselves. ' + wanted.length + ' have an ISBN to look up. ' + none + ' stay unclassified.' + (unread ? ' ' + unread + ' could not be read.' : '');
      status.textContent = summary;
      if (!wanted.length) return;
      const go = button('Look up ' + wanted.length + ' ISBN' + (wanted.length === 1 ? '' : 's'), async () => {
        go.remove();
        const stop = button('Stop', () => { stopped = true; stop.remove(); });
        actions.append(stop);
        let found = 0, asked = 0;
        for (const w of wanted) {
          if (stopped) break;
          status.textContent = 'Looking up ' + (asked + 1) + ' of ' + wanted.length + ': ' + w.item.title;
          try {
            const hit = await search(w.isbn);
            await save(w.item, { isbn: w.isbn, found: hit.found, where: hit.where });
            if (hit.found) found++;
            asked++;
          } catch (e) { status.textContent = e.message + ' Stopped after ' + asked + '.'; stop.remove(); return; }
        }
        stop.remove();
        if (d.isConnected) status.textContent = found + (found === 1 ? ' number' : ' numbers') + ' found from ' + asked + (asked === 1 ? ' ISBN.' : ' ISBNs.');
      }, 'primary');
      actions.append(go, el('p', { className: 'lib-facts', textContent: 'Only the ISBN numbers are sent, to openlibrary.org (and the Library of Congress through your local server).' }));
    })().catch((e) => { status.textContent = e.message; });
  }

  api.edit = edit;
  api.batch = batch;
  api.read = read;
})(typeof window !== 'undefined' ? window : globalThis);
