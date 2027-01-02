'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Shops = require('../js/library/shops.js');
const Find = require('../js/library/find.js');

test('shops: Papercut store products become front and back covers, kept only when the words match', () => {
  const data = { products: [
    { title: 'Python The Complete Manual', handle: 'python', product_type: 'E-Book', published_at: '2025-03-01', tags: ['coding'], body_html: '<p>Learn Python</p>', images: [{ src: 'https://x/front.jpg' }, { src: 'https://x/back.jpg' }] },
    { title: 'Canon Complete Manual', handle: 'canon', images: [{ src: 'https://x/canon.jpg' }] },
  ] };
  const r = Shops.read('pcl', data, 'Python Complete Manual', 5);
  assert.deepStrictEqual(r.map((x) => x.type), ['magazine', 'back cover']);
  assert.strictEqual(r[0].image, 'https://x/front.jpg');
  assert.ok(r[0].credit.includes('pclpublications.myshopify.com/products/python'));
});

test('shops: Pocketmags answers and the Papercut listing read into magazine covers', () => {
  const pm = Shops.read('pocketmags', { results: [{ titleSlugUrl: 'a-mag', titleName: 'A &amp; B Manual', image: { src: 's.jpg', srcset: 's.jpg 1x, big.jpg 2x' } }] }, 'a', 5);
  assert.strictEqual(pm[0].image, 'big.jpg');
  assert.strictEqual(pm[0].name, 'A & B Manual');
  const html = '<a href="/cloud-manual" class="cover__link"><img class="cover__img" src="c.jpg" srcset="c.jpg 300w, c2.jpg 600w"><span class="cover__name">Cloud Computing The Complete Manual</span></a>';
  const l = Shops.read('pclmags', [html], 'Cloud Computing', 5);
  assert.strictEqual(l[0].image, 'c2.jpg');
});

test('shops: every engine has a fixed address where only the words change', () => {
  for (const [id, e] of Object.entries(Shops.ENGINES)) assert.ok(/^https:\/\/[a-z.]+\.(com)\//.test(e.url('a b', 1, 'book')), id);
  assert.ok(Shops.ENGINES.pocketmags.url('x&y').includes('x%26y'));
});

test('find: ordering lowers results that carry many extra words', () => {
  const q = { title: 'The Complete Photoshop Lightroom Manual', who: '' };
  const long = 'Adobe Photoshop Lightroom Classic 2026 User Guide: The Complete Step-by-Step, Beginners- to- Professionals Manual For Photographers';
  assert.ok(Find.rank(q, 'Photoshop Lightroom The Complete Manual') > Find.rank(q, long));
  assert.strictEqual(Find.score(q, long), 1);
});

test('find: CoverFind answers become results with the big picture and every source named', () => {
  const r = Find.coverfindResults({ results: [{ title: 'Cloud Computing The Complete Manual', authors: [], cover: 'small.jpg', big: 'big.jpg', sources: ['pocketmags', 'pcl'], page: 'https://p' }, { title: 'no picture' }] });
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].image, 'big.jpg');
  assert.ok(r[0].credit.startsWith('CoverFind · pocketmags+pcl'));
});

test('library: the EPUB and the PDF of one book share one entry; different authors and same formats stay apart', () => {
  const Core = require('../js/library/core.js');
  const it = (id, title, author, ext) => ({ id, title, author, ext, shelf: 'books', path: 'd/' + id + '.' + ext });
  const out = Core.joinFormats([it('a', 'Rust Book', '', 'pdf'), it('b', 'Rust Book', 'Ann Author', 'epub'), it('c', 'Dune', 'Frank Herbert', 'epub'), it('d', 'Dune', 'Other Person', 'pdf'), it('e', 'Twin', '', 'pdf'), it('f', 'Twin', '', 'pdf')]);
  assert.deepStrictEqual(out.map((x) => x.id), ['b', 'c', 'd', 'e', 'f']);
  assert.deepStrictEqual(Core.formatsOf(out[0]).map((f) => f.ext + ':' + f.id), ['epub:b', 'pdf:a']);
  const cal = Core.formatsOf({ id: 'k', ext: 'epub', path: 'Cal/Book - A.epub', formats: ['epub', 'pdf'] });
  assert.deepStrictEqual(cal.map((f) => f.path), ['Cal/Book - A.epub', 'Cal/Book - A.pdf']);
});

test('reader: scrambled fonts (IDPF embedding) are not DRM; a cut-short ZIP still lists its parts', async () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../js/reader/reader.js'), 'utf8');
  assert.match(src, /obfuscation\|embedding\|#RC\$\|font/);
  assert.match(src, /ttf\|otf\|ttc\|woff2\?\|eot/);
  global.window = global; global.self = global;
  require('../js/reader/archive.js');
  const A = global.FileCraftArchive;
  // mimetype stored entry, then the file stops: no directory at the end
  const name = Buffer.from('mimetype'), body = Buffer.from('application/epub+zip');
  const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(0, 8); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(body.length, 22); h.writeUInt16LE(name.length, 26);
  const z = await A.zip(new Blob([h, name, body, Buffer.from('PK\x03\x04cut')]));
  assert.strictEqual(z.partial, true);
  assert.deepStrictEqual(z.entries.map((e) => e.name), ['mimetype']);
  assert.strictEqual(new TextDecoder().decode(await z.read(z.entries[0])), 'application/epub+zip');
});

test('find: series words (complete, manual, user…) do not lower a match', () => {
  const q = { title: 'The Complete GoPro User Manual', who: '' };
  assert.strictEqual(Find.score(q, 'GoPro The Complete Manual'), 1);
  assert.strictEqual(Find.score(q, 'Unleash Your Iphone 17 The Complete, Step-By-Step Manual'), 0);
});
