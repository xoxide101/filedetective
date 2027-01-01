/* KF8 (AZW3) and HUFF/CDIC Kindle books, through the vendored foliate-js mobi.js.
   Returns raw book HTML: the reader sanitises it before it is shown.
   Callers must have rejected DRM already (FileCraftArchive.mobi does).
   API: window.FileCraftKindle = { open(blob) } */
(function (root) {
  'use strict';

  const MAX_RESOURCE = 50 * 1024 * 1024;

  /* Compressed fonts are inflated in pieces, so a small book cannot expand without limit. */
  async function unzlib(data, max) {
    const limit = max || MAX_RESOURCE;
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) { await reader.cancel(); throw new Error('A book resource is over the safety size limit.'); }
      chunks.push(value);
    }
    return new Uint8Array(await new Blob(chunks).arrayBuffer());
  }

  /* foliate points at a KF8 place with a CSS selector on id, name or aid, escaped by CSS.escape. */
  function target(selector) {
    const m = /^\[(id|name|aid)="(.*)"\]$/i.exec(selector || '');
    if (!m) return { attr: '', anchor: '' };
    const value = m[2].replace(/\\(?:([0-9a-f]{1,6})[ \t\n]?|(.))/gi, (all, hex, ch) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ch));
    return { attr: m[1].toLowerCase(), anchor: value };
  }

  async function parse(blob, options) {
    if (blob.size > 150 * 1024 * 1024) throw new Error('This Kindle book is too large to open.');
    const { MOBI } = await import('../vendor/foliate/mobi.js');
    return new MOBI({ unzlib }).open(blob, options);
  }

  /* The cover picture alone, without unpacking any of the book's text. */
  async function cover(blob) {
    const book = await parse(blob, { headerOnly: true });
    if (book.headers.palmdoc.encryption) return null;
    return (await book.getCover()) || null;
  }

  async function open(blob) {
    const book = await parse(blob);
    const mobi = book.mobi;
    const kf8 = typeof book.loadFlow === 'function';
    /* Take the book's own markup as text; foliate would otherwise parse it and make blob: pages. */
    book.parser = { parseFromString: (s) => s };

    const sections = [], indexOf = new Map();
    book.sections.forEach((s, i) => {
      if (!s.createDocument) return;
      indexOf.set(i, sections.length);
      sections.push({ size: s.size, raw: s.createDocument });
    });

    const toc = [];
    const walk = async (items, depth) => {
      for (const t of items || []) {
        if (toc.length > 1000) return;
        try {
          let index, anchor = '', attr = '';
          if (kf8) {
            const found = await book.resolveHref(t.href);
            if (found) {
              index = found.index;
              ({ attr, anchor } = target(found.anchor({ querySelector: (s) => s })));
            }
          } else [index, anchor] = book.splitTOCHref(t.href);
          const title = String(t.label || '').trim().replace(/\s+/g, ' ');
          if (title && indexOf.has(index)) toc.push({ title, section: indexOf.get(index), anchor, attr, depth });
        } catch (e) { /* broken table of contents entry */ }
        await walk(t.subitems, depth + 1);
      }
    };
    await walk(book.toc, 0);
    if (!toc.length) {
      for (let i = 0; i < sections.length; i++) {
        const h = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(await sections[i].raw());
        const title = h ? h[1].replace(/<[^>]*>/g, '').trim() : '';
        if (title) toc.push({ title, section: i, anchor: '', depth: 0 });
      }
    }

    return {
      sections, toc,
      /* Bytes of a picture named by `kindle:embed:XXXX` (KF8) or a recindex number (older books). */
      async image(src) {
        const wrapper = kf8 && /^kindle:flow:(\w+)\?mime=image\/svg/.exec(src);
        if (wrapper) {
          /* A cover page: an SVG around one picture. Show the picture itself. */
          try { src = (/kindle:embed:\w+/.exec(mobi.decode(await book.loadFlow(parseInt(wrapper[1], 32)))) || [''])[0]; } catch (e) { return null; }
        }
        const embed = /^kindle:embed:(\w+)/.exec(src);
        const n = embed ? parseInt(embed[1], 32) : /^\d+$/.test(src) ? Number(src) : 0;
        if (!n) return null;
        try { return new Uint8Array(await mobi.loadResource(n - 1)); } catch (e) { return null; }
      },
      /* Style sheet named by `kindle:flow:XXXX` (KF8). */
      async css(href) {
        const flow = kf8 && /^kindle:flow:(\w+)\?mime=text\/css/.exec(href);
        if (!flow) return '';
        try { return mobi.decode(await book.loadFlow(parseInt(flow[1], 32))); } catch (e) { return ''; }
      },
    };
  }

  /* Swaps the `kindle:embed:` and `kindle:flow:` addresses in style sheets and style attributes
     for what `load(address)` returns: a data: URL, or '' when there is nothing to show. */
  async function inline(text, load) {
    const pattern = /kindle:(?:embed|flow):\w+(?:\?mime=[\w/+.-]+)?/g;
    const urls = new Map();
    for (const address of new Set(text.match(pattern) || [])) urls.set(address, await load(address));
    return text.replace(pattern, (address) => urls.get(address));
  }

  root.FileCraftKindle = { open, cover, target, inline, unzlib };
  if (typeof module !== 'undefined') module.exports = root.FileCraftKindle;
})(typeof window !== 'undefined' ? window : globalThis);
