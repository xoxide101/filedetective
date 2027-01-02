'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const Core = require('../js/library/core');
const Imports = require('../js/library/imports');
const Archive = require('../js/reader/archive');
const Zip = require('../js/zip');
const Art = require('../js/library/art');
const Catalogue = require('../js/library/catalogue');

test('Dewey numbers: read from the file, ranked by source, guessed only when labelled, and sorted', () => {
  assert.equal(Catalogue.cleanDdc('005.13/3'), '005.133');
  assert.equal(Catalogue.cleanDdc('813/.54'), '813.54');
  assert.equal(Catalogue.cleanDdc('[Fic]'), '');
  assert.equal(Catalogue.findIsbn('Effective Java 9780134685991.pdf'), '9780134685991');
  assert.equal(Catalogue.findIsbn('Report 9780134685999.pdf'), '');
  const meta = Imports.opf('<package><metadata><dc:title>T</dc:title><dc:identifier opf:scheme="ISBN">9780134685991</dc:identifier><dc:subject opf:authority="DDC">005.133</dc:subject></metadata></package>');
  assert.deepEqual([meta.isbn, meta.ddc], ['9780134685991', '005.133']);
  assert.deepEqual(Catalogue.numberFor({ ddc: '813.54' }, { typed: '641.5', found: '100' }), { ddc: '641.5', source: 'typed' });
  assert.equal(Catalogue.numberFor({ ddc: '813.54' }, { found: '100' }).source, 'file');
  assert.equal(Catalogue.numberFor({}, { guess: '900' }).source, 'guessed');
  const books = [
    { title: 'Unknown', author: 'A Zed', dewey: '' }, { title: 'Novel', author: 'B Young', dewey: '813.54' },
    { title: 'Java', author: 'Joshua Bloch', dewey: '005.133' }, { title: 'Soup', author: 'C Cook', dewey: '641.5' },
  ];
  assert.deepEqual(Core.sortItems(books, 'dewey').map((b) => b.title), ['Java', 'Soup', 'Novel', 'Unknown']);
  assert.deepEqual(Core.sortItems(books, 'dewey', true).map((b) => b.title), ['Novel', 'Soup', 'Java', 'Unknown']);
});

test('Dewey lookup asks Open Library, then the Library of Congress, and records nothing it did not get', async () => {
  const fetch = (docs) => async (url) => { assert.match(url, /^https:\/\/openlibrary\.org\/search\.json\?q=isbn:9780134685991&fields=ddc/); return { ok: true, json: async () => ({ docs }) }; };
  const congress = async () => '<mods><classification authority="lcc">QA76</classification><classification authority="ddc" edition="23">005.133</classification></mods>';
  assert.deepEqual(await Catalogue.lookup('9780134685991', { fetch: fetch([{}, { ddc: ['[Fic]', '005.13/3'] }]) }), { found: '005.133', where: 'Open Library' });
  assert.deepEqual(await Catalogue.lookup('9780134685991', { fetch: fetch([]), congress }), { found: '005.133', where: 'Library of Congress' });
  assert.deepEqual(await Catalogue.lookup('9780134685991', { fetch: fetch([]) }), { found: '', where: '' });
});

test('sorting skips The/A/An, files authors surname first and series in reading order', () => {
  const titles = (list) => list.map((i) => i.title);
  const book = (title, author, series, index) => ({ shelf: 'books', title, author, series: series || '', index: index == null ? null : index });
  const items = [
    book('The Hobbit', 'J.R.R. Tolkien'), book('Anna Karenina', 'Tolstoy, Leo'), book('A Study in Scarlet', 'Arthur Conan Doyle', 'Holmes', 1),
    book('Dune', 'Frank Herbert'), book('Untitled notes', ''), book('The Sign of Four', 'Arthur Conan Doyle', 'Holmes', 2),
  ];
  assert.deepEqual(titles(Core.sortItems(items, 'title')), ['Anna Karenina', 'Dune', 'The Hobbit', 'The Sign of Four', 'A Study in Scarlet', 'Untitled notes']);
  assert.deepEqual(titles(Core.sortItems(items, 'author')), ['A Study in Scarlet', 'The Sign of Four', 'Dune', 'The Hobbit', 'Anna Karenina', 'Untitled notes']);
  assert.deepEqual(titles(Core.sortItems(items, 'author', true)), ['Anna Karenina', 'The Hobbit', 'Dune', 'The Sign of Four', 'A Study in Scarlet', 'Untitled notes']);
  assert.deepEqual(titles(Core.sortItems(items, 'series')).slice(0, 2), ['A Study in Scarlet', 'The Sign of Four']);
  assert.equal(Core.lastFirst('Ursula K. Le Guin'), 'Le Guin, Ursula K.');
  assert.equal(Core.lastFirst('Martin Luther King Jr.'), 'King, Martin Luther');
  assert.equal(Core.lastFirst('Neil Gaiman, Terry Pratchett'), 'Gaiman, Neil');
  assert.equal(Core.sortKey({ shelf: 'music', artist: 'The Beatles' }, 'author'), 'Beatles');
  assert.deepEqual(['Émile', '1984', '“Quoted”', 'Ω'].map((t) => Core.letterOf(Core.sortName(t))), ['E', '0–9', 'Q', '#']);
  try {
    Core.setArticles(['le', "l'"]);
    assert.deepEqual(['Le Père Goriot', "L’Étranger", 'The Hobbit', 'Lemon'].map(Core.sortName), ['Père Goriot', 'Étranger', 'The Hobbit', 'Lemon']);
  } finally { Core.setArticles(Core.ARTICLES); }
});

test('spine titles drop format words, ISBNs and timestamps but keep real titles', () => {
  assert.equal(Core.spineTitle('Advanced_CPP_Programming_Cookbook.pdf'), 'Advanced CPP Programming Cookbook');
  assert.equal(Core.spineTitle('Clean Code 9780132350884 (PDF)'), 'Clean Code');
  assert.equal(Core.spineTitle('Python Tricks - EPUB'), 'Python Tricks');
  assert.equal(Core.spineTitle('Go in Action webpdf 2023-08-01T12-16-50Z'), 'Go in Action');
  assert.equal(Core.spineTitle('Learning PDF'), 'Learning PDF');
  assert.equal(Core.spineTitle('PDF'), 'PDF');
});

test('one spine for the same title in different formats, never for two files of one format', () => {
  const book = (id, title, ext, author) => ({ id, title, ext, author, shelf: 'books' });
  const sets = Core.spineSets([
    book(1, 'Clean Code', 'pdf', 'Martin'), book(2, 'Clean Code PDF', 'pdf', ''), book(3, 'Clean_Code', 'epub', ''),
    book(4, 'Clean Code', 'mobi', 'Someone Else'),
  ]);
  assert.deepEqual(sets.map((s) => s.map((e) => e.id)), [[1, 3], [2, 4]]);
});

test('spine titles break between words over two lines and only then shrink and cut', () => {
  const measure = (t, size) => t.length * size * 0.5;
  assert.deepEqual(Art.spineLines('Dune', 200, measure), { size: 14, lines: ['Dune'] });
  assert.deepEqual(Art.spineLines('Advanced C++ Programming Cookbook', 140, measure).lines, ['Advanced C++', 'Programming Cookbook']);
  assert.deepEqual(Art.spineLines('Clean Code: A Handbook of Craft', 140, measure).lines, ['Clean Code', 'A Handbook of Craft']);
  const long = Art.spineLines('one two three four five six seven eight nine ten eleven twelve', 100, measure);
  assert.equal(long.size, 12);
  assert.equal(long.lines.length, 2);
  assert.ok(long.lines[1].endsWith('…'));
  assert.ok(long.lines.every((l) => measure(l, 12) <= 100));
});

test('a picture is flagged by where it came from, never guessed', () => {
  assert.equal(Art.autoFlag({}, true), 'original');
  assert.equal(Art.autoFlag({ coverPath: 'a/cover.jpg', coverUrl: 'https://server/cover.jpg' }, true), 'original');
  assert.equal(Art.autoFlag({ coverUrl: 'https://catalog/cover' }, true), 'unknown');
  assert.equal(Art.autoFlag({}, false), 'generated');
});

test('a page of print is told apart from a cover', () => {
  const W = 240, H = 360;
  const page = (paint) => {
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    paint((x0, y0, w, h, rgb) => {
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) data.set(rgb, (y * W + x) * 4);
    });
    return Art.looksLikeText(data, W, H);
  };
  const lines = (box) => { for (let y = 30; y < 320; y += 11) for (let x = 20; x < 210; x += 14) box(x, y, 10, 4, [30, 30, 30]); };
  assert.equal(page(lines), true);
  assert.equal(page((box) => box(0, 0, W, H, [30, 60, 120])), false, 'a coloured cover');
  assert.equal(page((box) => { box(40, 60, 160, 24, [20, 20, 20]); box(70, 110, 100, 10, [20, 20, 20]); }), false, 'a plain title page');
  assert.equal(page((box) => { lines(box); box(40, 60, 160, 160, [40, 40, 40]); }), false, 'a page holding a large picture');
});
const LibArchive = require('../js/reader/libarch');
const Kindle = require('../js/reader/kindle');
const Sqlite = require('../js/library/sqlite');

let DatabaseSync = null;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (e) { /* Node below 22.5 */ }

test('calibre metadata.db: books, authors and series are read across many pages and overflowing rows', { skip: !DatabaseSync }, () => {
  const file = path.join(os.tmpdir(), 'fc-calibre-' + process.pid + '.db');
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA page_size=512;
      CREATE TABLE books ( id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL DEFAULT 'Unknown' COLLATE NOCASE,
        pubdate TIMESTAMP, series_index REAL NOT NULL DEFAULT 1.0, path TEXT NOT NULL DEFAULT "", UNIQUE(id, path));
      CREATE TABLE authors ( id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE, UNIQUE(name) );
      CREATE TABLE series ( id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE );
      CREATE TABLE books_authors_link ( id INTEGER PRIMARY KEY, book INTEGER NOT NULL, author INTEGER NOT NULL );
      CREATE TABLE books_series_link ( id INTEGER PRIMARY KEY, book INTEGER NOT NULL, series INTEGER NOT NULL );`);
    const add = db.prepare('INSERT INTO books (title, pubdate, series_index, path) VALUES (?, ?, ?, ?)');
    for (let i = 1; i <= 300; i++) add.run('Book ' + i, '0101-01-01 00:00:00+00:00', 1, 'A/Book ' + i + ' (' + i + ')');
    const long = 'Long '.repeat(600);
    add.run(long, '1998-05-01 00:00:00+00:00', 2.5, 'Frank Herbert/Dune (301)');
    db.exec(`INSERT INTO authors VALUES (1, 'Herbert| Frank'), (2, 'Émile Zola');
      INSERT INTO series VALUES (7, 'Dune Saga');
      INSERT INTO books_authors_link VALUES (1, 301, 1), (2, 301, 2);
      INSERT INTO books_series_link VALUES (1, 301, 7);`);
    db.close();
    const books = Imports.calibre(Sqlite.open(new Uint8Array(fs.readFileSync(file))));
    assert.equal(books.size, 301);
    assert.deepEqual(books.get('frank herbert/dune (301)'), { title: long, author: 'Herbert, Frank, Émile Zola', series: 'Dune Saga', index: 2.5, year: '1998' });
    assert.deepEqual(books.get('a/book 7 (7)'), { title: 'Book 7', author: '', series: '', index: null, year: '' });
  } finally {
    fs.rmSync(file, { force: true });
  }
  assert.throws(() => Sqlite.open(new Uint8Array(1024)), /Not an SQLite/);
});

test('libarch: bulk reading unpacks once and matches by full path; protected and oversized archives are refused', async () => {
  const fake = (over) => {
    const log = { unpacked: 0, closed: 0 };
    const client = Object.assign({
      hasEncryptedData: async () => null,
      listFiles: async () => [{ type: 'DIR', path: 'a/', size: 0 }, { type: 'FILE', path: 'a/1.png', size: 1 }, { type: 'FILE', path: '__proto__/2.png', size: 1 }],
      extractFiles: async () => { log.unpacked++; return [{ path: 'a/1.png', fileData: 'one' }, { path: '__proto__/2.png', fileData: 'two' }]; },
    }, over);
    return { log, options: { bulk: true, connect: async () => ({ client, failed: new Promise(() => {}), close: () => log.closed++ }) } };
  };
  const ok = fake();
  const arc = await LibArchive.open({ size: 10 }, ok.options);
  assert.deepEqual(arc.entries.map((e) => e.name), ['a/1.png', '__proto__/2.png']);
  assert.deepEqual(await Promise.all(arc.entries.map((e) => arc.read(e))), ['one', 'two']);
  assert.equal(ok.log.unpacked, 1);

  const locked = fake({ hasEncryptedData: async () => true });
  await assert.rejects(LibArchive.open({ size: 10 }, locked.options), /password protected/);
  assert.equal(locked.log.closed, 1);
  const bomb = fake({ listFiles: async () => [{ type: 'FILE', path: 'x', size: 2 ** 32 }] });
  await assert.rejects(LibArchive.open({ size: 10 }, bomb.options), /safety size limit/);

  // One huge member must stop a bulk unpack even when a small page is asked for.
  const big = fake({ listFiles: async () => [{ type: 'FILE', path: 'a/1.png', size: 1 }, { type: 'FILE', path: 'x', size: 200 * 1024 * 1024 }] });
  const mixed = await LibArchive.open({ size: 10 }, big.options);
  await assert.rejects(mixed.read(mixed.entries[0]), /safety size limit/);
  assert.equal(big.log.unpacked, 0);

  // Closing while unpacking ends the pending read.
  const slow = fake({ extractFiles: () => new Promise(() => {}) });
  const closing = await LibArchive.open({ size: 10 }, slow.options);
  const pending = assert.rejects(closing.read(closing.entries[0]), /closed|could not be unpacked/);
  closing.close();
  await pending;
});

test('kindle: contents targets keep their attribute and undo CSS escaping', () => {
  assert.deepEqual(Kindle.target('[aid="\\31 A"]'), { attr: 'aid', anchor: '1A' });
  assert.deepEqual(Kindle.target('[id="ch\\.2"]'), { attr: 'id', anchor: 'ch.2' });
  assert.deepEqual(Kindle.target(undefined), { attr: '', anchor: '' });
});

test('kindle: malformed HUFF/CDIC data is refused instead of looping', async () => {
  const { huffcdic } = await import('../js/vendor/foliate/mobi.js');
  const load = (codeLength) => {
    const huff = Buffer.alloc(16 + 1024 + 256);
    huff.write('HUFF');
    huff.writeUInt32BE(16, 8);
    huff.writeUInt32BE(1040, 12);
    for (let i = 0; i < 256; i++) huff.writeUInt32BE(0x80 | codeLength, 16 + i * 4);
    // One dictionary entry that expands to itself.
    const cdic = Buffer.alloc(16 + 5);
    cdic.write('CDIC');
    cdic.writeUInt32BE(16, 4);
    cdic.writeUInt32BE(1, 8);
    cdic.writeUInt32BE(1, 12);
    cdic.writeUInt16BE(2, 16);
    cdic.writeUInt16BE(1, 18);
    const records = [huff, cdic].map((b) => Uint8Array.from(b).buffer);
    return huffcdic({ huffcdic: 0, numHuffcdic: 2 }, async (i) => records[i]);
  };
  for (const codeLength of [0, 8]) {
    const decompress = await load(codeLength);
    assert.throws(() => decompress(new Uint8Array([0])), /Damaged HUFF/);
  }
});

test('archive: an unpacker that never answers is given up on and closed', async () => {
  let closed = false;
  const connect = async () => ({ client: { hasEncryptedData: () => new Promise(() => {}) }, failed: new Promise(() => {}), close: () => { closed = true; } });
  await assert.rejects(LibArchive.open({ size: 10 }, { connect, timeout: 20 }), /did not answer/);
  assert.equal(closed, true);
});

test('kindle: a compressed resource cannot expand past the limit', async () => {
  const packed = require('node:zlib').deflateSync(Buffer.alloc(100000));
  await assert.rejects(Kindle.unzlib(packed, 1000), /safety size limit/);
  assert.equal((await Kindle.unzlib(packed)).length, 100000);
});

test('kindle: style sheet addresses become the book\'s own data', async () => {
  const css = '@font-face{src:url(kindle:embed:0001?mime=font/ttf)} p{background:url("kindle:flow:0002?mime=image/svg+xml")}';
  const load = async (address) => (address.startsWith('kindle:embed') ? 'data:font/ttf;base64,AAE=' : '');
  assert.equal(await Kindle.inline(css, load), '@font-face{src:url(data:font/ttf;base64,AAE=)} p{background:url("")}');
});

test('art: sidecar front, spine and back are found, and folder-wide names only when the folder holds one title', () => {
  const files = new Map(['dune.epub', 'dune.front.jpg', 'dune-back.png', 'binder.jpg', 'back.jpg'].map((n) => [n, n]));
  assert.deepEqual(Art.sidecars(files, 'dune', true), { front: 'dune.front.jpg', spine: 'binder.jpg', back: 'dune-back.png' });
  assert.deepEqual(Art.sidecars(files, 'emma', false), {});
});

test('art: spine thickness and wrap cuts follow the book model', () => {
  assert.equal(Art.geom({ shelf: 'books', pages: 400 }).spine, 25);
  assert.equal(Art.geom({ shelf: 'music' }).spine, 10);
  const g = Art.geom({ shelf: 'books' });
  const [a, b] = Art.wrapCuts(g);
  assert.ok(Math.abs(a - (1 - b)) < 1e-9 && b > a);
});

test('art: online answers keep only usable pictures and their credit', () => {
  const found = Art.openverseResults({ results: [{ thumbnail: 'javascript:alert(1)' }, { thumbnail: 'https://api.openverse.org/t/1', title: 'Moon', creator: 'A', license: 'by', license_version: '4.0' }] });
  assert.equal(found.length, 1);
  assert.match(found[0].credit, /Moon · A · CC by 4\.0/);
  assert.equal(Art.openLibraryResults({ docs: [{ cover_i: 'x"' }, { cover_i: 7, title: 'Dune' }] })[0].image, 'https://covers.openlibrary.org/b/id/7-L.jpg');
});
const { startServer } = require('../server/server');

const item = (name, dir, extra) => Core.makeItem(Object.assign({ id: dir + name, name, path: dir + name }, extra));

test('index.html loads the Library: its button and every library and reader file', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /id="fc-libmode-btn"/);
  for (const dir of ['js/library', 'js/reader']) {
    for (const f of fs.readdirSync(path.join(root, dir)).filter((n) => /\.(js|css)$/.test(n) && !n.endsWith('-worker.js'))) {
      assert.ok(html.includes('./' + dir + '/' + f + '?v='), dir + '/' + f + ' is not loaded');
    }
  }
});

test('shelves follow the file type, and folders decide for PDF and text', () => {
  assert.equal(Core.shelfFor('a.flac', 'x/a.flac'), 'music');
  assert.equal(Core.shelfFor('a.mkv', 'x/a.mkv'), 'video');
  assert.equal(Core.shelfFor('a.cbr', 'x/a.cbr'), 'comics');
  assert.equal(Core.shelfFor('a.pdf', 'Magazines/a.pdf'), 'magazines');
  assert.equal(Core.shelfFor('a.pdf', 'Newspapers/a.pdf'), 'newspapers');
  assert.equal(Core.shelfFor('a.pdf', 'Docs/a.pdf'), 'books');
  assert.equal(Core.shelfFor('a.exe', 'x/a.exe'), '');
});

test('compact dates and known titles shelve a downloaded newspaper', () => {
  const name = 'wallstreetjournal_20261223_TheWallStreetJournal.pdf';
  assert.equal(Core.shelfFor(name, name), 'newspapers');
  const paper = item(name, '');
  assert.deepEqual([paper.series, paper.date, paper.title], ['The Wall Street Journal', '2026-12-23', 'The Wall Street Journal — 2026-12-23']);
  assert.equal(Core.shelfFor('The Economist 2026-03-07.pdf', 'x.pdf'), 'magazines');
  assert.equal(Core.shelfFor('Australian Gourmet Traveller.pdf', 'x.pdf'), 'magazines');
  assert.equal(Core.shelfFor('Lemonade recipes.pdf', 'x.pdf'), 'books');
  assert.equal(Core.shelfFor('invoice_20261223.pdf', 'x.pdf'), 'books');
});

test('reshelving reads the name again but keeps sidecar details; only compatible shelves are offered', () => {
  const moved = Core.reshelve(Object.assign(item('Daily Planet 2026-01-05.pdf', 'Books/'), { author: 'Kept' }), 'newspapers');
  assert.deepEqual([moved.shelf, moved.series, moved.date, moved.author], ['newspapers', 'Daily Planet', '2026-01-05', 'Kept']);
  assert.equal(Core.canShelve('a.mp3', 'books'), true);
  assert.equal(Core.canShelve('a.mp3', 'comics'), false);
  assert.equal(Core.canShelve('a.pdf', 'music'), false);
  assert.equal(Core.canShelve('a.exe', 'books'), false);
  /* Lessons: audio or video for a book, only ever set by hand. */
  assert.equal(Core.canShelve('a.mp4', 'lessons'), true);
  assert.equal(Core.canShelve('a.mp3', 'lessons'), true);
  assert.equal(Core.canShelve('a.pdf', 'lessons'), false);
  assert.equal(Core.shelfFor('Lessons/Joshua Bloch - Effective Java.mp4', 'Lessons/Joshua Bloch - Effective Java.mp4'), 'video');
  const lesson = Core.reshelve(item('Joshua Bloch - Effective Java.mp4', 'Tutorials/'), 'lessons');
  assert.deepEqual([lesson.shelf, lesson.author, lesson.title], ['lessons', 'Joshua Bloch', 'Effective Java']);
  assert.ok(Core.SHELVES.find((s) => s.id === 'lessons').manual);
});

test('identical files show once with their other paths; similar names are found', () => {
  const rec = (id, hash, size) => ({ id, hash, size, path: id, shelf: 'books' });
  const out = Core.dedupe([rec('a', 'h', 1), rec('b', 'h', 1), rec('c', 'h', 2), rec('d', '', 1)], (i) => (i.id === 'b' ? 1 : 0));
  assert.deepEqual(out.map((i) => i.id), ['b', 'c', 'd']);
  assert.deepEqual(out[0].copies, ['a']);
  const like = 'wallstreetjournal_20261223_TheWallStreetJournal.pdf';
  assert.equal(Core.similar('wallstreetjournal_20261224_TheWallStreetJournal.pdf', like), true);
  assert.equal(Core.similar('nytimes_20261223.pdf', like), true);
  assert.equal(Core.similar('wallstreetjournal_20261224.epub', like), false);
  assert.equal(Core.similar('vol 2.cbr', 'vol 1.cbz'), true);
  // A file FileCraft already had, not yet readable to hash, is not shown a second time.
  const both = Core.dedupe([
    { id: 'add', name: 'A.pdf', size: 10, shelf: 'books', path: 'x/A.pdf' },
    { id: 'db', name: 'a.pdf', size: 10, shelf: 'books', path: 'lib/a.pdf', linked: true },
    { id: 'other', name: 'b.pdf', size: 10, shelf: 'books', path: 'lib/b.pdf', linked: true },
  ], (i) => (i.linked ? 0 : 1));
  assert.deepEqual(both.map((i) => i.id), ['add', 'other']);
});

test('names give series, numbers and dates', () => {
  const ep = item('The.Show.S02E05.Pilot.720p.mkv', 'TV/');
  assert.deepEqual([ep.series, ep.season, ep.index, ep.title], ['The Show', 2, 5, 'S02E05 Pilot']);
  const comic = item('Saga 007 (2013).cbz', 'Comics/');
  assert.deepEqual([comic.series, comic.index, comic.year], ['Saga', 7, '2013']);
  const book = item('Ann Author - Big Saga 02 - The Middle.epub', 'Books/');
  assert.deepEqual([book.author, book.series, book.index, book.title], ['Ann Author', 'Big Saga', 2, 'The Middle']);
  const paper = item('Daily Bugle 2024-03-09.pdf', 'Newspapers/');
  assert.deepEqual([paper.series, paper.date], ['Daily Bugle', '2024-03-09']);
  const mag = item('Maker Monthly March 2023.pdf', 'Magazines/');
  assert.deepEqual([mag.series, mag.date], ['Maker Monthly', '2023-03']);
});

test('series group in reading order and offer the next one', () => {
  const list = ['Saga 10.cbz', 'Saga 2.cbz', 'Saga 1.cbz', 'Lone.cbz'].map((n) => item(n, 'Comics/'));
  const g = Core.group(list, 'title');
  assert.equal(g.length, 2);
  assert.deepEqual(g.find((x) => x.group).items.map((x) => x.index), [1, 2, 10]);
  assert.equal(Core.nextInSeries(list, list[1]).name, 'Saga 10.cbz');
  assert.equal(Core.nextInSeries(list, list[0]), null);
  const progress = { [list[0].id]: { fraction: 0.5, at: 1 }, [list[1].id]: { fraction: 1, done: true, at: 2 } };
  assert.deepEqual(Core.continueList(list, progress).map((x) => x.name), ['Saga 10.cbz']);
});

test('Calibre folders show one card per book', () => {
  const list = ['b.mobi', 'b.epub'].map((n) => item(n, 'Cal/Author/Book/'));
  const merged = Core.mergeFormats(list, new Set(['Cal/Author/Book']));
  assert.equal(merged.length, 1);
  assert.equal(merged[0].ext, 'epub');
  assert.deepEqual(merged[0].formats, ['epub', 'mobi']);
});

test('reads Calibre OPF, ComicInfo, Kodi nfo and iTunes XML', () => {
  const opf = Imports.opf('<package><metadata xmlns:dc="x"><dc:title>Dune &amp; Sand</dc:title><dc:creator opf:role="aut">F. H.</dc:creator><dc:date>1965-08-01</dc:date><meta name="calibre:series" content="Dune"/><meta name="calibre:series_index" content="1.0"/></metadata></package>');
  assert.deepEqual(opf, { title: 'Dune & Sand', author: 'F. H.', series: 'Dune', index: 1, year: '1965' });
  const ci = Imports.comicInfo('<ComicInfo><Series>Akira</Series><Number>3</Number><Manga>YesAndRightToLeft</Manga></ComicInfo>');
  const fb = Imports.fb2('<FictionBook><description><title-info><author><first-name>Ann</first-name><last-name>Lee</last-name></author><book-title>Tide</book-title><sequence name="Sea" number="2"/></title-info></description></FictionBook>');
  assert.deepEqual([fb.title, fb.author, fb.series, fb.index], ['Tide', 'Ann Lee', 'Sea', 2]);
  assert.deepEqual([ci.series, ci.index, ci.rtl], ['Akira', 3, true]);
  const nfo = Imports.nfo('<episodedetails><title>One</title><showtitle>S</showtitle><season>1</season><episode>2</episode></episodedetails>');
  assert.deepEqual([nfo.series, nfo.season, nfo.index], ['S', 1, 2]);
  const tracks = Imports.itunes('<plist><dict><key>Tracks</key><dict><key>1</key><dict><key>Name</key><string>Song</string><key>Location</key><string>file:///C:/Music/Band/My%20Album/01.mp3</string></dict></dict></dict></plist>');
  assert.equal(tracks[0].path, '/C:/Music/Band/My Album/01.mp3');
  const matched = Imports.matchByPath([{ id: 'x', path: 'Band/My Album/01.mp3' }], tracks);
  assert.equal(matched.get('x').title, 'Song');
});

test('XML entities declared in a DTD are not expanded', () => {
  const d = Imports.parseXml('<!DOCTYPE a [<!ENTITY boom "BOOM">]><a>&boom;</a>');
  assert.ok(!JSON.stringify(d).includes('"BOOM"'));
});

test('OPDS keeps downloadable books and drops script links', () => {
  const page = Imports.opds('<feed><link rel="next" href="?p=2"/>' +
    '<entry><title>B</title><link rel="http://opds-spec.org/acquisition" type="application/x-mobipocket-ebook" href="/b.mobi"/><link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="/b.epub"/></entry>' +
    '<entry><title>Bad</title><link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="javascript:alert(1)"/></entry>' +
    '<entry><title>Shelf</title><link type="application/atom+xml" href="sub"/></entry></feed>', 'http://books.example/opds/');
  assert.equal(page.books[0].url, 'http://books.example/b.epub');
  assert.equal(page.books[1].url, '');
  assert.equal(page.folders[0].url, 'http://books.example/opds/sub');
  assert.equal(page.next, 'http://books.example/opds/?p=2');
});

test('reads ZIP and TAR containers', async () => {
  const made = await Zip.make([{ name: 'p/01.txt', data: new TextEncoder().encode('hello '.repeat(50)) }]);
  const blob = made instanceof Blob ? made : new Blob([made]);
  const zip = await Archive.zip(blob);
  assert.equal(zip.entries[0].name, 'p/01.txt');
  assert.equal(new TextDecoder().decode(await zip.read(zip.entries[0])), 'hello '.repeat(50));

  const tarBytes = Buffer.alloc(2048);
  tarBytes.write('a.txt', 0);
  tarBytes.write('00000000002\0', 124);
  tarBytes.write('0', 156);
  tarBytes.write('hi', 512);
  const tar = await Archive.tar(new Blob([tarBytes]));
  assert.equal(new TextDecoder().decode(await tar.read(tar.entries[0])), 'hi');
});

test('reads a ZIP64 archive', async () => {
  const name = Buffer.from('a.txt'), data = Buffer.from('hello');
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(name.length, 26);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt32LE(0xffffffff, 20);
  cd.writeUInt32LE(0xffffffff, 24);
  cd.writeUInt16LE(name.length, 28);
  cd.writeUInt16LE(28, 30);
  cd.writeUInt32LE(0xffffffff, 42);
  const extra = Buffer.alloc(28);
  extra.writeUInt16LE(1, 0);
  extra.writeUInt16LE(24, 2);
  extra.writeBigUInt64LE(5n, 4);
  extra.writeBigUInt64LE(5n, 12);
  extra.writeBigUInt64LE(0n, 20);
  const cdAt = local.length + name.length + data.length, cdSize = cd.length + name.length + extra.length;
  const end64 = Buffer.alloc(56);
  end64.writeUInt32LE(0x06064b50, 0);
  end64.writeBigUInt64LE(1n, 32);
  end64.writeBigUInt64LE(BigInt(cdSize), 40);
  end64.writeBigUInt64LE(BigInt(cdAt), 48);
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeBigUInt64LE(BigInt(cdAt + cdSize), 8);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0xffff, 10);
  end.writeUInt32LE(0xffffffff, 12);
  end.writeUInt32LE(0xffffffff, 16);
  const z = await Archive.zip(new Blob([local, name, data, cd, name, extra, end64, locator, end]));
  assert.deepEqual(z.entries.map((e) => e.name), ['a.txt']);
  assert.equal(new TextDecoder().decode(await z.read(z.entries[0])), 'hello');
});

function mobiFile(text, encryption) {
  const r0 = Buffer.alloc(16);
  r0.writeUInt16BE(1, 0);
  r0.writeUInt16BE(1, 8);
  r0.writeUInt16BE(encryption, 12);
  const header = Buffer.alloc(78 + 16 + 2);
  header.write('BOOKMOBI', 60);
  header.writeUInt16BE(2, 76);
  header.writeUInt32BE(header.length, 78);
  header.writeUInt32BE(header.length + r0.length, 86);
  return new Blob([header, r0, Buffer.from(text)]);
}

test('opens unprotected MOBI and refuses DRM', async () => {
  assert.equal((await Archive.mobi(mobiFile('<p>Hi</p>', 0))).html, '<p>Hi</p>');
  await assert.rejects(Archive.mobi(mobiFile('x', 2)), Archive.DrmError);
  const huff = Buffer.from(await mobiFile('x', 0).arrayBuffer());
  huff.writeUInt16BE(17480, 78 + 16 + 2);
  await assert.rejects(Archive.mobi(new Blob([huff])), (e) => e.needsKindle === true);
  assert.equal(new TextDecoder().decode(Archive.palmDocDecompress(Uint8Array.from([97, 98, 99, 0x80, 0x18, 0xe1]))), 'abcabc a');
});

test('server: raw files can be sought, and the relay only serves its own page', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-lib-'));
  const s = await startServer({ port: 0, dataDir: path.join(root, 'data') });
  const base = s.url.replace(/\/$/, '');
  const upstream = http.createServer((req, res) => {
    if (req.url === '/hop') { res.writeHead(302, { Location: '/feed' }); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(req.method + ' ' + (req.headers.authorization || '') + ' ' + (req.headers.cookie || 'nocookie'));
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  try {
    const json = async (url, init) => (await fetch(base + url, init)).json();
    const lib = (await json('/api/libraries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Up', upload: true }) })).library;
    await json('/api/libraries/' + lib.id + '/files?path=a.txt', { method: 'PUT', body: '0123456789' });
    await json('/api/libraries/' + lib.id + '/finish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    let rows = [];
    for (let i = 0; !rows.length && i < 100; i++) {
      await new Promise((r) => setTimeout(r, 50));
      rows = (await json('/api/search?q=&library=' + lib.id)).rows;
    }
    const id = rows[0].id;
    const part = await fetch(base + '/api/files/' + id + '/raw', { headers: { range: 'bytes=2-4' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), 'bytes 2-4/10');
    assert.equal(await part.text(), '234');
    assert.equal((await fetch(base + '/api/files/' + id + '/raw', { headers: { range: 'bytes=20-' } })).status, 416);

    const target = 'http://127.0.0.1:' + upstream.address().port + '/hop';
    const relay = (headers, url) => fetch(base + '/api/library-proxy', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers), body: JSON.stringify({ url: url || target, headers: { Authorization: 'Basic abc', Cookie: 'secret=1' } }) });
    const mine = { 'x-filecraft-library': '1' };
    const ok = await relay(mine);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('content-type'), 'application/octet-stream');
    assert.equal(await ok.text(), 'GET Basic abc nocookie');
    assert.equal((await relay({})).status, 403);
    assert.equal((await relay(Object.assign({ origin: 'https://other.example' }, mine))).status, 403);
    assert.equal((await relay(mine, 'file:///etc/passwd')).status, 400);
    assert.equal((await relay(mine, 'http://169.254.169.254/latest')).status, 400);
  } finally {
    upstream.close();
    await s.close();
    try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
});

test('book names: edition stays with the title, only a name is taken as the author', () => {
  const L = require('../js/library/core');
  const p = (n) => { const r = L.parseName(n, 'Books/' + n, 'books'); return [r.title, r.author || '']; };
  assert.deepStrictEqual(p('Unreal Engine 4.x Scripting with C++ Cookbook - Second Edition.pdf'), ['Unreal Engine 4.x Scripting with C++ Cookbook, Second Edition', '']);
  assert.deepStrictEqual(p('Learning Blender - 3rd Edition.pdf'), ['Learning Blender, 3rd Edition', '']);
  assert.deepStrictEqual(p('Stephen King - Carrie.epub'), ['Carrie', 'Stephen King']);
  assert.deepStrictEqual(p('Dune - Frank Herbert.epub'), ['Dune', 'Frank Herbert']);
  assert.deepStrictEqual(p('Neil Gaiman & Terry Pratchett - Good Omens.epub'), ['Good Omens', 'Neil Gaiman & Terry Pratchett']);
  assert.deepStrictEqual(p('Game Development with Rust and WebAssembly - Learn how to run Rust on the web.pdf'), ['Game Development with Rust and WebAssembly - Learn how to run Rust on the web', '']);
});
