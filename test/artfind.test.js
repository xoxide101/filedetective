'use strict';

const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createArtPages, isPublic, robotsAllows, imagesIn } = require('../server/art-pages');
const Find = require('../js/library/find');

test('only public addresses count as public', () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.0.1', '169.254.1.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '2002:7f00:1::', 'localhost']) assert.ok(!isPublic(a), a);
  for (const a of ['93.184.216.34', '2606:4700::1111']) assert.ok(isPublic(a), a);
});

test('robots.txt: our group, longest rule, wildcards', () => {
  const text = 'User-agent: *\nDisallow: /private\nAllow: /private/covers\nDisallow: /*.pdf$\n\nUser-agent: other\nDisallow: /';
  assert.ok(robotsAllows(text, '/book'));
  assert.ok(!robotsAllows(text, '/private/x'));
  assert.ok(robotsAllows(text, '/private/covers/1'));
  assert.ok(!robotsAllows(text, '/a/b.pdf'));
  assert.ok(!robotsAllows('User-agent: *\nAllow: /\n\nUser-agent: FileCraft\nDisallow: /', '/book'));
});

test('a page gives its preview picture first, then the largest srcset picture, not scripts or data URLs', () => {
  const html = '<head><meta property="og:image" content="/social.jpg"></head>' +
    '<img src="s.jpg" srcset="s.jpg 100w, big.jpg?a=1&amp;b=2 900w" alt="Front">' +
    '<script>var x = \'<img src="no.jpg">\';</script><!-- <img src="no2.jpg"> --><img src="data:image/png;base64,AA"><img src="logo.svg">';
  assert.deepStrictEqual(imagesIn(html, 'https://example.org/a/page').map((i) => i.url),
    ['https://example.org/social.jpg', 'https://example.org/a/big.jpg?a=1&b=2']);
});

test('the server reads a page and a picture, and stops at robots.txt, refusals and private addresses', async (t) => {
  const site = http.createServer((req, res) => {
    const send = (status, type, body) => { res.writeHead(status, { 'Content-Type': type }); res.end(body); };
    if (req.url === '/robots.txt') return send(200, 'text/plain', 'User-agent: *\nDisallow: /no');
    if (req.url === '/page') return send(200, 'text/html', '<img src="/cover.png">');
    if (req.url === '/cover.png') return send(200, 'image/png', Buffer.from([1, 2, 3]));
    if (req.url === '/moved') { res.writeHead(302, { Location: '/no/cover.png' }); return res.end(); }
    return send(403, 'text/html', 'refused');
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  t.after(() => site.close());
  const base = 'http://127.0.0.1:' + site.address().port;
  const pages = createArtPages({ isPublic: () => true, gap: 0 });

  assert.deepStrictEqual((await pages.page(base + '/page')).images.map((i) => i.url), [base + '/cover.png']);
  assert.deepStrictEqual([...(await pages.image(base + '/cover.png')).body], [1, 2, 3]);
  await assert.rejects(pages.image(base + '/page'), /not a picture/);
  await assert.rejects(pages.page(base + '/no/page'), /robots\.txt/);
  await assert.rejects(pages.image(base + '/moved'), /robots\.txt/);
  await assert.rejects(pages.page(base + '/blocked'), /refused \(HTTP 403\)/);
  await assert.rejects(createArtPages({ gap: 0 }).page(base + '/page'), /Only public/);
  await assert.rejects(createArtPages({ gap: 0 }).page('http://localhost:' + site.address().port + '/page'), /Only public/);
  await assert.rejects(pages.page('file:///etc/passwd'), /http/);
});

test('only the same ISBN, or title, name and year all agreeing, is certain enough to pick unasked', () => {
  const q = Find.queryFor({ shelf: 'music', album: 'Abbey Road', title: 'Something', artist: 'The Beatles', year: 1969 });
  const hit = { name: 'Abbey Road (Remastered)', by: 'The Beatles', year: '1969' };
  assert.ok(Find.sameWork(q, hit));
  for (const other of [{ year: '2019' }, { year: '' }, { by: 'Beatles Tribute Band' }, { name: 'Abbey Road (Live)' }, { name: 'Abbey Road Sessions' }]) {
    assert.ok(!Find.sameWork(q, { ...hit, ...other }), JSON.stringify(other));
  }
  assert.ok(Find.sameWork({ title: 'Dune', who: 'Herbert, Frank', year: '1965' }, { name: 'Dune', by: 'Frank Herbert', year: '1965' }));
  assert.ok(!Find.sameWork({ title: 'Dune', who: '', year: '1965' }, { name: 'Dune', by: '', year: '1965' }));
  assert.ok(Find.sameWork({ isbn: '9780306406157' }, { isbn: '0306406152' }));
  assert.ok(!Find.sameWork({ isbn: '' }, { isbn: '9780306406157' }));
});

test('ISBNs are checked, and searches use the best words known', () => {
  assert.strictEqual(Find.isbnClean('978-0-306-40615-7'), '9780306406157');
  assert.strictEqual(Find.isbnClean('0-8044-2957-X'), '080442957X');
  assert.strictEqual(Find.isbnClean('9780306406158'), '');
  assert.strictEqual(Find.queryFor({ shelf: 'books', title: 'Dune', series: 'Dune Chronicles', author: 'Herbert' }).title, 'Dune');
  assert.strictEqual(Find.queryFor({ shelf: 'comics', title: '#3', series: 'Saga', index: 3 }).title, 'Saga 3');
  assert.deepStrictEqual(Find.queryFor({ shelf: 'music', title: 'Song', album: 'LP', artist: 'A', albumArtist: 'B', year: 1999 }), { title: 'LP', who: 'B', isbn: '', year: '1999' });
});

test('answers from art sources are read into pictures, skipping entries without one', () => {
  const itunes = Find.itunesResults({ results: [{ artworkUrl100: 'http://is1.mzstatic.com/a/100x100bb.jpg', collectionName: 'LP' }, {}] });
  assert.deepStrictEqual(itunes.map((r) => r.image), ['https://is1.mzstatic.com/a/1200x1200bb.jpg']);
  const discogs = Find.discogsResults({ results: [{ id: 1, cover_image: 'https://img/x/spacer.gif' }, { id: 2, cover_image: 'https://img/c.jpg', title: 'T' }] });
  assert.deepStrictEqual(discogs.map((r) => r.credit), ['Discogs release 2']);
  assert.strictEqual(Find.googleBooksResults({ items: [{ volumeInfo: { title: 'X' } }] }).length, 0);
  assert.strictEqual(Find.tmdbResults({ results: [{ poster_path: '/p.jpg', title: 'Film' }, { title: 'None' }] }).length, 1);
});

test('looser searches drop brackets, subtitles, issue numbers and dates, closest first', () => {
  const titles = Find.variants({ title: 'Byte Magazine - The Small Systems Journal Vol. 4 No. 2 (scan)', who: '', isbn: '', year: '' }).map((v) => v.title);
  assert.strictEqual(titles[0], 'Byte Magazine - The Small Systems Journal Vol. 4 No. 2 (scan)');
  assert.strictEqual(titles[titles.length - 1], 'Byte Magazine');
  assert.strictEqual(Find.variants({ title: 'Compute March 1983', who: '' }).pop().title, 'Compute');
  assert.deepStrictEqual(Find.variants({ title: 'Dune', who: 'Herbert' }).map((v) => v.who), ['Herbert', '']);
  assert.strictEqual(Find.variants({ title: '1984', who: '' }).length, 1);
});

test('both ISBN forms are tried, results are scored, and only usable sites become links', () => {
  assert.deepStrictEqual(Find.isbnForms('080442957X'), ['9780804429573', '080442957X']);
  assert.deepStrictEqual(Find.isbnForms('9780306406157'), ['9780306406157', '0306406152']);
  assert.strictEqual(Find.score({ title: 'Abbey Road', who: 'Beatles' }, 'Abbéy Road · The Beatles'), 1);
  assert.strictEqual(Find.score({ title: 'Abbey Road', who: '' }, 'Road'), 0.5);
  assert.deepStrictEqual(Find.siteLink({ name: 'Mine', url: 'https://example.org/s?q={q}' }, 'a b'), ['Mine', 'https://example.org/s?q=a%20b']);
  assert.strictEqual(Find.siteLink({ url: 'javascript:alert({q})' }, 'x'), null);
  assert.strictEqual(Find.siteLink({ url: 'https://example.org/' }, 'x'), null);
});

test('Internet Archive, Wikimedia and Library of Congress answers become pictures', () => {
  const ia = Find.archiveResults({ response: { docs: [{ identifier: 'byte-1979-02', title: 'Byte', year: '1979', mediatype: 'texts' }, { identifier: 'tape', mediatype: 'software' }, { identifier: '../x' }] } });
  assert.deepStrictEqual(ia.map((r) => [r.type, r.image]), [['texts', 'https://archive.org/download/byte-1979-02/page/cover_w600.jpg'], ['software', 'https://archive.org/services/img/tape']]);
  const asked = (only) => decodeURIComponent(Find.archiveUrl({ title: 'Atari', who: '' }, only));
  assert.match(asked(), /q=\(atari\) AND NOT mediatype:collection$/);
  assert.match(asked({ type: 'texts', collection: 'computer magazines" OR x' }), /q=\(atari\) AND mediatype:texts AND collection:computermagazinesORx$/);
  const wm = Find.wikimediaResults({ query: { pages: { 1: { index: 1, title: 'File:Cover.jpg', imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://upload.wikimedia.org/c.jpg' }] }, 2: { index: 2, title: 'File:Doc.pdf', imageinfo: [{ mime: 'application/pdf', thumburl: 'https://x/p.jpg' }] } } } });
  assert.deepStrictEqual(wm.map((r) => r.label), ['Cover']);
  const loc = Find.locResults({ results: [{ title: 'Poster', image_url: ['//tile.loc.gov/a_150px.jpg#h=1', '//tile.loc.gov/a_640px.jpg'] }, { title: 'None', image_url: ['https://elsewhere.example/x.jpg'] }] });
  assert.deepStrictEqual(loc.map((r) => r.image), ['https://tile.loc.gov/a_640px.jpg']);
});

test('a dragged picture is taken by its image address, not the page it links to', () => {
  assert.strictEqual(Find.droppedAddress('https://site/page', '<a href="x"><img alt="" src="https://site/c.jpg?a=1&amp;b=2"></a>', ''), 'https://site/c.jpg?a=1&b=2');
  assert.strictEqual(Find.droppedAddress('# comment\nhttps://site/c.png', '', ''), 'https://site/c.png');
  assert.strictEqual(Find.droppedAddress('', '', 'just words'), '');
});
