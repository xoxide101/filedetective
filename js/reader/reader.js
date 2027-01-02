/* Full-screen reader: paged EPUB, FB2, MOBI, HTML and text; PDF; CBZ/CBT.
   Book content is untrusted: it is sanitised, then shown in a frame that cannot run
   scripts and whose CSP blocks every network request.
   API: window.FileCraftReader = { open, close } */
(function (root) {
  'use strict';

  const A = () => root.FileCraftArchive;
  const IMAGE = /\.(jpe?g|png|gif|webp|bmp|avif)$/i;
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', svg: 'image/svg+xml' };
  const ARCHIVE_ORDER = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const extOf = (n) => (/\.([^./\\]+)$/.exec(n || '') || ['', ''])[1].toLowerCase();

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k.startsWith('on')) n.addEventListener(k.slice(2), attrs[k]);
      else if (k === 'text') n.textContent = attrs[k];
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    for (const c of kids) if (c != null) n.append(c);
    return n;
  }

  function dataUrl(bytes, type) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(new Blob([bytes], { type }));
    });
  }

  function decodeText(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 300));
    const m = /(?:encoding|charset)\s*=\s*["']?([\w-]+)/i.exec(head);
    if (m) { try { return new TextDecoder(m[1]).decode(bytes); } catch (e) { /* unknown label */ } }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { return new TextDecoder('windows-1252').decode(bytes); }
  }

  /* ---------- sanitising ---------- */
  const DROP = 'script,iframe,frame,frameset,object,embed,applet,form,input,button,select,textarea,meta,link,base,noscript,template,audio,video,source,track,portal';

  /* Returns safe body HTML. `image(src)` maps a book-local image to a data: URL. */
  async function clean(html, image) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll(DROP).forEach((n) => n.remove());
    const styles = Array.from(doc.querySelectorAll('style')).map((s) => { const t = s.textContent; s.remove(); return t; });
    const all = Array.from(doc.body.querySelectorAll('*'));
    for (const n of all) {
      const tag = n.localName;
      let src = '';
      if (tag === 'img') src = n.getAttribute('src') || n.getAttribute('recindex') || '';
      if (tag === 'image') src = n.getAttribute('xlink:href') || n.getAttribute('href') || '';
      for (const a of Array.from(n.attributes)) {
        const name = a.name.toLowerCase();
        if (name.startsWith('on') || name === 'srcset' || name === 'srcdoc' || name === 'href' || name === 'xlink:href' || name === 'src' || name === 'action' || name === 'formaction' || name === 'background' || name === 'poster') n.removeAttribute(a.name);
      }
      if (src) {
        const url = /^data:image\//i.test(src) ? src : await image(src);
        if (url) n.setAttribute(tag === 'img' ? 'src' : 'href', url);
        else if (tag === 'img') n.remove();
      }
    }
    return { body: doc.body.innerHTML, css: styles.join('\n') };
  }

  /* ---------- reflowable sources: { sections:[{title, load()}], toc:[{title, section, anchor}] } ---------- */
  function resolvePath(base, href) {
    const parts = base.split('/').slice(0, -1);
    let clean_ = String(href).split('#')[0].split('?')[0];
    try { clean_ = decodeURIComponent(clean_); } catch (e) { /* literal % */ }
    for (const p of clean_.split('/')) {
      if (p === '..') parts.pop();
      else if (p && p !== '.') parts.push(p);
    }
    return parts.join('/');
  }

  /* Is an EPUB really locked? Only when the files its META-INF lists as encrypted are scrambled. A book whose lock was
     removed can keep a left-over rights.xml or encryption.xml while every page reads fine: that one opens.
     Font obfuscation (IDPF and Adobe) is not a lock. Answers null, or the kind of lock. */
  const looksPlain = (name, b) => {
    if (!b || !b.length) return false;
    if (/\.(x?html?|xml|opf|ncx|css|svg|txt)$/i.test(name)) { const t = new TextDecoder().decode(b.slice(0, 600)).replace(/^\uFEFF/, '').trimStart(); return t.startsWith('<') || /^[@/\w.#:-]/.test(t) && !/[\x00-\x08]/.test(t); }
    return (b[0] === 0xFF && b[1] === 0xD8) || (b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0x47 && b[1] === 0x49) || (b[0] === 0x52 && b[1] === 0x49) || (b[0] === 0x4F && b[1] === 0x54) || (b[0] === 0x00 && b[1] === 0x01);
  };
  async function epubLock(z) {
    const byName = new Map(z.entries.map((e) => [e.name, e]));
    const rights = byName.has('META-INF/rights.xml'), apple = byName.has('META-INF/sinf.xml');
    let listed = [];
    if (byName.has('META-INF/encryption.xml')) {
      const d = new DOMParser().parseFromString(decodeText(await z.read(byName.get('META-INF/encryption.xml'))), 'application/xml');
      for (const data of Array.from(d.getElementsByTagNameNS('*', 'EncryptedData'))) {
        const m = data.getElementsByTagNameNS('*', 'EncryptionMethod')[0];
        const ref = data.getElementsByTagNameNS('*', 'CipherReference')[0];
        /* Font scrambling (IDPF 2008/embedding, Adobe #RC) is not DRM: many DRM-free shops (Fanatical…) use it.
           Only pages and pictures count; fonts are never a lock. */
        if (!ref || /obfuscation|embedding|#RC$|font/i.test((m && m.getAttribute('Algorithm')) || '')) continue;
        const uri = decodeURIComponent(ref.getAttribute('URI') || '');
        if (/\.(ttf|otf|ttc|woff2?|eot)$/i.test(uri) || /\/fonts?\//i.test(uri)) continue;
        listed.push(uri);
      }
    }
    const kind = rights ? 'Adobe ADEPT' : apple ? 'Apple FairPlay' : 'encrypted pages';
    if (!listed.length) return apple ? kind : null;   // rights.xml alone locks nothing
    for (const name of listed.slice(0, 3)) {
      const e = byName.get(name) || byName.get(name.replace(/^\//, ''));
      if (!e) continue;
      let b = null;
      try { b = await z.read(e); } catch (err) { return kind; }
      if (!looksPlain(name, b)) return kind;
    }
    return null;   // left-over lock files: the pages read
  }
  /* For the Library: the lock of an EPUB file, or null. */
  async function drmOf(blob) { try { return await epubLock(await A().zip(blob)); } catch (e) { return null; } }

  async function epubSource(blob) {
    const z = await A().zip(blob);
    const byName = new Map(z.entries.map((e) => [e.name, e]));
    const read = async (name) => { const e = byName.get(name); if (!e && z.partial) throw new Error('This copy of the book is cut short (an unfinished download or copy): only ' + z.entries.length + ' of its parts arrived and the pages are missing. Download it again from the shop.'); if (!e) throw new Error('The book is missing ' + name + '.'); return z.read(e); };
    const text = async (name) => decodeText(await read(name));
    const xml = async (name) => new DOMParser().parseFromString(await text(name), 'application/xml');
    const byTag = (d, t) => Array.from(d.getElementsByTagNameNS('*', t));

    const lock = await epubLock(z);
    if (lock) throw Object.assign(new (A().DrmError)(), { message: 'This EPUB is locked with DRM (' + lock + '). FileCraft does not open locked files; another format of the same book may read.' });
    const rootfile = byTag(await xml('META-INF/container.xml'), 'rootfile')[0];
    if (!rootfile) throw new Error('This EPUB has no package document.');
    const opfPath = rootfile.getAttribute('full-path');
    const opf = await xml(opfPath);
    const manifest = new Map();
    for (const it of byTag(opf, 'item')) {
      manifest.set(it.getAttribute('id'), { path: resolvePath(opfPath, it.getAttribute('href')), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' });
    }
    const spine = byTag(opf, 'itemref').map((r) => manifest.get(r.getAttribute('idref'))).filter((x) => x && byName.has(x.path));
    if (!spine.length) throw new Error('This EPUB has no readable chapters.');
    const index = new Map(spine.map((s, i) => [s.path, i]));

    const toc = [];
    const addToc = (title, base, href, depth) => {
      const path = resolvePath(base, href);
      if (title && index.has(path)) toc.push({ title: title.trim().replace(/\s+/g, ' '), section: index.get(path), anchor: String(href).split('#')[1] || '', depth });
    };
    const items = Array.from(manifest.values());
    const nav = items.find((x) => /\bnav\b/.test(x.props));
    const ncx = items.find((x) => x.type === 'application/x-dtbncx+xml');
    if (nav && byName.has(nav.path)) {
      const d = new DOMParser().parseFromString(await text(nav.path), 'text/html');
      const list = Array.from(d.querySelectorAll('nav')).find((n) => /toc/.test(n.getAttribute('epub:type') || '')) || d.querySelector('nav');
      if (list) list.querySelectorAll('a[href]').forEach((a) => {
        let depth = -1;
        for (let n = a; n && n !== list; n = n.parentElement) if (n.localName === 'ol') depth++;
        addToc(a.textContent, nav.path, a.getAttribute('href'), Math.max(0, depth));
      });
    }
    if (!toc.length && ncx && byName.has(ncx.path)) {
      for (const p of byTag(await xml(ncx.path), 'navPoint')) {
        const label = byTag(p, 'text')[0], content = byTag(p, 'content')[0];
        let depth = 0;
        for (let n = p.parentElement; n && n.localName === 'navPoint'; n = n.parentElement) depth++;
        if (label && content) addToc(label.textContent, ncx.path, content.getAttribute('src'), depth);
      }
    }

    const sections = spine.map((s) => ({
      size: byName.get(s.path).size,
      async load() {
        const raw = await text(s.path);
        const image = async (src) => {
          if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return '';
          const p = resolvePath(s.path, src), e = byName.get(p);
          return e ? dataUrl(await z.read(e), MIME[extOf(p)] || 'image/jpeg') : '';
        };
        /* Self-closing tags such as <a/> must not swallow the rest of the chapter in the HTML parser. */
        const out = await clean(raw.replace(/<(a|div|span|p|title|script|style)\b([^>]*?)\/>/gi, '<$1$2></$1>'), image);
        const doc = new DOMParser().parseFromString(raw, 'text/html');
        for (const l of doc.querySelectorAll('link[rel~="stylesheet"][href]')) {
          const p = resolvePath(s.path, l.getAttribute('href'));
          if (byName.has(p)) out.css += '\n' + await text(p);
        }
        return out;
      },
    }));
    return { sections, toc };
  }

  async function fb2Source(blob, name) {
    let bytes;
    if (/\.(fbz|zip)$/i.test(name)) {
      const z = await A().zip(blob);
      const e = z.entries.find((x) => /\.fb2$/i.test(x.name));
      if (!e) throw new Error('There is no FB2 book in this archive.');
      bytes = await z.read(e);
    } else bytes = new Uint8Array(await blob.arrayBuffer());
    const d = new DOMParser().parseFromString(decodeText(bytes), 'application/xml');
    const tags = (n, t) => Array.from(n.getElementsByTagNameNS('*', t));
    if (tags(d, 'parsererror').length || !tags(d, 'body').length) throw new Error('This FB2 file is not readable.');
    const binaries = new Map(tags(d, 'binary').map((b) => [b.getAttribute('id'), 'data:' + (MIME[extOf(b.getAttribute('id'))] || b.getAttribute('content-type') || 'image/jpeg') + ';base64,' + b.textContent.replace(/\s+/g, '')]));
    const HTML = { p: 'p', emphasis: 'em', strong: 'strong', title: 'h2', subtitle: 'h3', epigraph: 'blockquote', cite: 'blockquote', poem: 'div', stanza: 'div', v: 'div', 'empty-line': 'br', table: 'table', tr: 'tr', td: 'td', th: 'th', sub: 'sub', sup: 'sup', code: 'code', strikethrough: 's', 'text-author': 'cite', section: 'section' };
    const convert = (node, into) => {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) into.append(c.textContent);
        else if (c.nodeType === 1) {
          if (c.localName === 'image') {
            const href = Array.from(c.attributes).find((a) => a.localName === 'href');
            const url = href && binaries.get(href.value.replace(/^#/, ''));
            if (url && /^data:image\//.test(url)) into.append(el('img', { src: url }));
            continue;
          }
          const out = document.createElement(HTML[c.localName] || 'span');
          convert(c, out);
          into.append(out);
        }
      }
      return into;
    };
    const blocks = [];
    for (const body of tags(d, 'body')) {
      const kids = Array.from(body.children);
      const secs = kids.filter((k) => k.localName === 'section');
      const head = kids.filter((k) => k.localName !== 'section');
      if (head.length) blocks.push(head);
      for (const s of secs) blocks.push([s]);
    }
    const toc = [];
    const sections = blocks.map((nodes, i) => {
      const title = nodes.map((n) => (n.localName === 'title' ? n : Array.from(n.children).find((c) => c.localName === 'title'))).find(Boolean);
      if (title) toc.push({ title: title.textContent.trim().replace(/\s+/g, ' '), section: i, anchor: '', depth: 0 });
      return {
        async load() {
          const box = el('div');
          for (const n of nodes) convert({ childNodes: [n] }, box);
          return { body: box.innerHTML, css: '' };
        },
      };
    });
    return { sections, toc };
  }

  async function kindleSource(blob) {
    const book = await root.FileCraftKindle.open(blob);
    /* Pictures and embedded fonts, told apart by their first bytes. */
    const typeOf = (b) => {
      const magic = String.fromCharCode.apply(null, b.subarray(0, 4));
      if (magic === 'OTTO') return 'font/otf';
      if (magic === 'wOFF') return 'font/woff';
      if (magic === '\u0000\u0001\u0000\u0000' || magic === 'true') return 'font/ttf';
      return b[0] === 0x89 ? 'image/png' : b[0] === 0x47 ? 'image/gif' : 'image/jpeg';
    };
    const image = async (src) => {
      const bytes = await book.image(src);
      return bytes ? dataUrl(bytes, typeOf(bytes)) : '';
    };
    const sections = book.sections.map((s) => ({
      size: s.size,
      async load() {
        /* Self-closing tags such as <a/> must not swallow the rest of the chapter in the HTML parser. */
        const raw = (await s.raw()).replace(/<(a|div|span|p|title|script|style)\b([^>]*?)\/>/gi, '<$1$2></$1>');
        const out = await clean(raw, image);
        for (const l of new DOMParser().parseFromString(raw, 'text/html').querySelectorAll('link[href^="kindle:flow:"]')) out.css += '\n' + await book.css(l.getAttribute('href'));
                out.css = await root.FileCraftKindle.inline(out.css, image);
                out.body = await root.FileCraftKindle.inline(out.body, image);
        return out;
      },
    }));
    return { sections, toc: book.toc };
  }

  async function mobiSource(blob) {
    let book;
    /* The old parser runs first because it refuses DRM; foliate then gives a better reading of the same book. */
    try { book = await A().mobi(blob); }
    catch (e) {
      if (e.needsKindle) return kindleSource(blob);
      throw e;
    }
    try { return await kindleSource(blob); }
    catch (e) { /* the module cannot load from file://, so keep the simple reading */ }
    const chunks = book.html.split(/<mbp:pagebreak\s*\/?>/i).filter((c) => c.replace(/<[^>]*>/g, '').trim() || /<img/i.test(c));
    const toc = [];
    chunks.forEach((c, i) => {
      const h = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(c);
      if (h) toc.push({ title: h[1].replace(/<[^>]*>/g, '').trim(), section: i, anchor: '', depth: 0 });
    });
    const image = async (src) => {
      const bytes = book.images[Number(src) - 1];
      return bytes ? dataUrl(bytes, bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0x47 ? 'image/gif' : 'image/jpeg') : '';
    };
    return { sections: chunks.map((c) => ({ size: c.length, load: () => clean(c, image) })), toc };
  }

  /* Split long plain text or HTML so pagination stays fast. */
  function chunkText(text, size) {
    const out = [];
    for (let i = 0; i < text.length;) {
      let end = Math.min(text.length, i + size);
      if (end < text.length) { const nl = text.lastIndexOf('\n', end); if (nl > i + size / 2) end = nl + 1; }
      out.push(text.slice(i, end));
      i = end;
    }
    return out.length ? out : [''];
  }
  const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  async function textSource(blob, isHtml) {
    if (blob.size > 30 * 1024 * 1024) throw new Error('This text file is too large for the reader.');
    const text = decodeText(new Uint8Array(await blob.arrayBuffer()));
    if (isHtml) {
      const toc = [];
      return { sections: [{ load: () => clean(text, async () => '') }], toc };
    }
    return { sections: chunkText(text, 60000).map((c) => ({ size: c.length, load: async () => ({ body: '<div class="plain">' + escapeHtml(c) + '</div>', css: '' }) })), toc: [] };
  }

  /* ---------- paged sources: { count, render(i, boxW, boxH, fit, zoom) -> element, toc } ---------- */
  function imagePages(entries, read) {
    const urls = new Map();
    return {
      count: entries.length, toc: [],
      async render(i) {
        let url = urls.get(i);
        if (!url) {
          url = URL.createObjectURL(new Blob([await read(entries[i])], { type: MIME[extOf(entries[i].name)] }));
          urls.set(i, url);
          for (const [k, u] of urls) if (Math.abs(k - i) > 4) { URL.revokeObjectURL(u); urls.delete(k); }
        }
        const img = el('img', { src: url, alt: 'Page ' + (i + 1), draggable: 'false' });
        try { await img.decode(); } catch (e) { return el('div', { class: 'rd-bad', text: 'Page ' + (i + 1) + ' cannot be shown.' }); }
        return img;
      },
      destroy() { for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); },
    };
  }

  /* A PDF or comic without its own cover page (many magazine PDFs start on the contents): the cover you attached or
     found goes in front as page 1. Page numbers, contents and the magnifier move up by one. */
  function withCover(base, blob) {
    let url = null;
    return Object.assign({}, base, {
      count: base.count + 1, withCover: true,
      toc: (base.toc || []).map((t) => Object.assign({}, t, { section: t.section + 1 })),
      async render(i, w, h, fit, zoom) {
        if (i > 0) return base.render(i - 1, w, h, fit, zoom);
        if (!url) url = URL.createObjectURL(blob);
        const img = el('img', { src: url, alt: 'Front cover', draggable: 'false' });
        try { await img.decode(); } catch (e) { return el('div', { class: 'rd-bad', text: 'The cover picture cannot be shown.' }); }
        return img;
      },
      detail: base.detail ? async (i, width) => {
        if (i > 0) return base.detail(i - 1, width);
        if (!url) url = URL.createObjectURL(blob);
        const img = el('img', { src: url });
        await img.decode();
        return img;
      } : undefined,
      destroy() { if (url) URL.revokeObjectURL(url); if (base.destroy) base.destroy(); },
    });
  }

  async function comicSource(blob, name) {
    const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
    let arc;
    if (head[0] === 0x50 && head[1] === 0x4b) arc = await A().zip(blob);
    else if (root.FileCraftLibArchive.kind(head)) arc = await root.FileCraftLibArchive.open(blob, { bulk: true });
    else if (/\.cbt$/i.test(name)) arc = await A().tar(blob);
    else throw new Error('This is not a readable comic archive.');
    const pages = arc.entries.filter((e) => IMAGE.test(e.name) && !/(^|\/)(__MACOSX|\.)/.test(e.name)).sort((a, b) => ARCHIVE_ORDER.compare(a.name, b.name));
    const src = imagePages(pages, (e) => arc.read(e));
    if (arc.close) {
      const destroy = src.destroy;
      src.destroy = () => { destroy(); arc.close(); };
    }
    try {
      if (!pages.length) throw new Error('No pictures were found in this comic.');
      const info = arc.entries.find((e) => /(^|\/)comicinfo\.xml$/i.test(e.name));
      if (info && root.FileCraftLibImports) src.rtl = root.FileCraftLibImports.comicInfo(decodeText(await arc.read(info))).rtl;
    } catch (e) {
      src.destroy();
      throw e;
    }
    return src;
  }

  async function pdfSource(blob) {
    const lib = root.pdfjsLib;
    if (!lib) throw new Error('The PDF reader (pdf.js) did not load.');
    try { lib.GlobalWorkerOptions.workerSrc = new URL('js/vendor/pdf.worker.min.js?v=1', location.href).href; } catch (e) { /* default */ }
    let doc;
    try { doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise; }
    catch (e) {
      if (e && e.name === 'PasswordException') throw new Error('This PDF is password or DRM protected. FileCraft does not open protected files.');
      throw e;
    }
    const toc = [];
    const walk = async (list, depth) => {
      for (const o of list || []) {
        if (toc.length > 500) return;
        try {
          const dest = typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest;
          if (dest) toc.push({ title: o.title, section: await doc.getPageIndex(dest[0]), depth });
        } catch (e) { /* broken outline entry */ }
        await walk(o.items, depth + 1);
      }
    };
    await walk(await doc.getOutline(), 0);
    return {
      count: doc.numPages, toc,
      async render(i, boxW, boxH, fit, zoom) {
        const page = await doc.getPage(i + 1);
        const base = page.getViewport({ scale: 1 });
        const scale = (fit === 'width' ? boxW / base.width : fit === 'actual' ? 96 / 72 : Math.min(boxW / base.width, boxH / base.height)) * zoom;
        const dpr = Math.min(2, root.devicePixelRatio || 1);
        const vp = page.getViewport({ scale: scale * dpr });
        const canvas = el('canvas', { width: Math.ceil(vp.width), height: Math.ceil(vp.height) });
        canvas.style.width = Math.floor(vp.width / dpr) + 'px';
        canvas.style.height = Math.floor(vp.height / dpr) + 'px';
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        return canvas;
      },
      async detail(i, width) {
        const page = await doc.getPage(i + 1);
        const base = page.getViewport({ scale: 1 });
        /* Capped so a broadsheet page does not run a phone out of canvas memory. */
        const vp = page.getViewport({ scale: Math.min(width / base.width, Math.sqrt(16e6 / (base.width * base.height))) });
        const canvas = el('canvas', { width: Math.ceil(vp.width), height: Math.ceil(vp.height) });
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        return canvas;
      },
      destroy() { doc.destroy(); },
    };
  }

  async function djvuSource(blob) {
    const doc = await root.FileCraftDjvu.open(blob);
    return {
      count: doc.count, toc: [],
      async render(i, boxW, boxH, fit, zoom) {
        const dpr = Math.min(2, root.devicePixelRatio || 1);
        const box = fit === 'actual' ? { actual: 96 * zoom * dpr } : { width: boxW * zoom * dpr, height: fit === 'width' ? 0 : boxH * zoom * dpr };
        const { canvas, inchW, inchH } = await doc.render(i, box);
        /* The picture is never decoded above its own resolution, so the display size is set separately. */
        const scale = (fit === 'width' ? boxW / inchW : fit === 'actual' ? 96 : Math.min(boxW / inchW, boxH / inchH)) * zoom;
        canvas.style.width = Math.floor(inchW * scale) + 'px';
        canvas.style.height = Math.floor(inchH * scale) + 'px';
        return canvas;
      },
      async detail(i, width) { return (await doc.render(i, { width: Math.min(width, 4000), height: 0 })).canvas; },
      destroy() { doc.close(); },
    };
  }

  async function openSource(name, blob) {
    const n = name.toLowerCase(), x = extOf(n);
    if (x === 'epub') return epubSource(blob);
    if (x === 'fb2' || x === 'fbz' || n.endsWith('.fb2.zip')) return fb2Source(blob, n);
    if (['mobi', 'azw', 'azw3', 'prc'].includes(x)) return mobiSource(blob);
    if (x === 'pdf') return pdfSource(blob);
    if (x === 'djvu' || x === 'djv') return djvuSource(blob);
    if (['cbz', 'cbt', 'cbr', 'cb7'].includes(x)) return comicSource(blob, n);
    if (['html', 'htm', 'xhtml'].includes(x)) return textSource(blob, true);
    if (x === 'txt' || x === 'md') return textSource(blob, false);
    throw new Error('.' + x + ' files are not supported by the reader yet.');
  }

  /* ---------- the window ---------- */
  let current = null;

  /* The reader takes one history entry, so the browser's or phone's Back button closes it. */
  let leaving = false;
  const inHistory = () => !!(root.history.state && root.history.state.fcReader);
  const enterHistory = () => { if (!inHistory()) root.history.pushState({ fcReader: true }, ''); };
  root.addEventListener('popstate', () => {
    /* Our own step back may arrive after the next book has opened. */
    if (leaving) { leaving = false; if (current) enterHistory(); } else if (current) shut();
  });

  function close() {
    if (!current) return;
    shut();
    if (inHistory()) { leaving = true; root.history.back(); }
  }

  function shut() {
    if (!current) return;
    const c = current;
    current = null;
    c.save();
    if (c.source && c.source.destroy) c.source.destroy();
    window.removeEventListener('keydown', c.onKey, true);
    window.removeEventListener('resize', c.onResize);
    c.box.remove();
    if (c.chip) c.chip.remove();
    document.documentElement.style.overflow = c.pageOverflow;
    if (c.opts.onClose) c.opts.onClose();
  }

  async function open(opts) {
    shut();
    if (!leaving) enterHistory();
    const saved = opts.state || {};
    const prefs = Object.assign({ size: 100, fit: 'page', zoom: 1, spread: false, rtl: null, mag: 2.5 }, saved.prefs);
    const pos = Object.assign({ section: 0, frac: 0 }, saved.pos);
    const bookmarks = (saved.bookmarks || []).slice();
    const status = el('span', { class: 'rd-status', text: 'Opening…' });
    const stage = el('div', { class: 'rd-stage' });
    const side = el('aside', { class: 'rd-side', hidden: true });
    const tools = el('div', { class: 'rd-tools' });
    const slider = el('input', { type: 'range', class: 'rd-slider', min: '0', max: '1000', value: '0', 'aria-label': 'Position' });
    const btn = (label, title, fn) => el('button', { type: 'button', class: 'btn sm', title, 'aria-label': title, text: label, onclick: fn });
    const view = el('div', { class: 'rd-view' }, stage);
    const zoombar = el('div', { class: 'rd-zoom' });
    /* the book's own actions (the same as its ⋯ menu in the Library): the first two as buttons, all of them under ⋯ */
    const actions = (opts.actions || []).filter((a) => a && a.label);
    const menu = el('div', { class: 'rd-menu', role: 'menu', hidden: true });
    const runAct = (a) => { menu.hidden = true; if (a.closeFirst) close(); Promise.resolve(a.run()).catch((e) => { status.textContent = (e && e.message) || String(e); }); };
    for (const a of actions) menu.append(el('button', { type: 'button', class: 'rd-item', role: 'menuitem', text: a.label, title: a.title || a.label, onclick: () => runAct(a) }));
    const more = actions.length ? btn('⋯', 'Book: everything you can do with it (the same as the ⋯ dots in the Library)', () => { menu.hidden = !menu.hidden; }) : null;
    const quick = actions.filter((a) => a.quick).map((a) => btn(a.label, a.title || a.label, () => runAct(a)));
    const bookTools = el('div', { class: 'rd-book' }, ...quick, more, menu);
    const first = btn('⏮', 'First page (the cover)', () => go(0, 0));
    const goto = el('input', { type: 'number', class: 'rd-goto', min: '1', step: '1', 'aria-label': 'Go to page', title: 'Type a page number and press Enter' });
    const win = root.FileCraftWindow;
    const titleBar = win
      ? win.bar({ title: opts.title || opts.name, tools: [bookTools, tools], onMin: () => minimise(), onMax: () => box.classList.toggle('rd-windowed') === false, onClose: close, maxed: true })
      : el('header', { class: 'rd-bar' }, btn('✕', 'Close reader', close), el('b', { class: 'rd-title', text: opts.title || opts.name }), bookTools, tools);
    titleBar.classList.add('rd-bar', 'rd-titlebar');
    const box = el('div', { class: 'rd', role: 'dialog', 'aria-label': 'Reader' },
      titleBar,
      el('div', { class: 'rd-mid' }, side, view),
      el('footer', { class: 'rd-bar' }, first, btn('‹', 'Previous page', () => turn(-1)), slider, btn('›', 'Next page', () => turn(1)), status, goto, zoombar));
    document.body.append(box);
    document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !bookTools.contains(e.target)) menu.hidden = true; }, true);

    const c = current = { opts, box, source: null, fraction: saved.fraction || 0, pageOverflow: document.documentElement.style.overflow };
    document.documentElement.style.overflow = 'hidden';
    function minimise() {
      if (c.min) return;
      c.min = true; c.save(); box.hidden = true;
      document.documentElement.style.overflow = c.pageOverflow;
      c.chip = win.dock('📖 ' + (opts.title || opts.name) + ' · ' + status.textContent, () => {
        c.min = false; c.chip = null; box.hidden = false; document.documentElement.style.overflow = 'hidden'; redraw();
      });
    }
    let source, frame = null, page = 0, pages = 1, loaded = -1, busy = Promise.resolve(), lens = null, lensButton = null;
    const setLens = (on) => {
      if (!lens) return;
      lens.set(on);
      lensButton.setAttribute('aria-pressed', String(lens.on));
    };

    c.save = () => {
      if (!source || !opts.onSave) return;
      opts.onSave({ withCover: !!source.withCover, pos: Object.assign({}, pos), bookmarks: bookmarks.slice(), prefs: Object.assign({}, prefs), fraction: c.fraction, done: c.fraction >= 0.995 });
    };
    const isPaged = () => source.count != null;
    const rtl = () => (prefs.rtl == null ? !!((source && source.rtl) || opts.rtl) : prefs.rtl);
    const queue = (fn) => (busy = busy.then(() => (current === c ? fn() : null)).catch(fail));

    function fail(e) {
      stage.textContent = '';
      const box = el('div', { class: 'rd-error', role: 'alert', text: (e && e.message) || String(e) });
      stage.append(box);
      status.textContent = '';
      /* The same book in another format (the PDF of an EPUB that will not open): offer it, and open it straight away
         when there is just one. */
      const alts = (opts.alternatives || []).filter((a) => a && a.open);
      if (!alts.length) return;
      if (opts.onFail) { try { opts.onFail(e); } catch (err) { /* only a note */ } }
      if (alts.length === 1 && !opts.noAutoSwitch) { status.textContent = 'Opening the ' + alts[0].label + ' instead…'; setTimeout(() => { close(); alts[0].open(); }, 900); return; }
      const row = el('p', null);
      for (const a of alts) { const b = el('button', { class: 'btn sm', type: 'button', text: 'Open the ' + a.label + ' instead' }); b.addEventListener('click', () => { close(); a.open(); }); row.append(b, ' '); }
      box.append(row);
    }

    function report() {
      const n = isPaged() ? source.count : source.sections.length;
      if (isPaged()) {
        const shown = prefs.spread && pos.section > 0 && pos.section + 1 < n ? 2 : 1;
        c.fraction = n > 1 ? Math.min(1, (pos.section + shown - 1) / (n - 1)) : 1;
        status.textContent = (pos.section + 1) + (shown === 2 ? '–' + (pos.section + 2) : '') + ' / ' + n;
      } else {
        c.fraction = Math.min(1, (pos.section + (pages > 1 ? page / (pages - 1) : 1) * (1 - 0.001)) / n);
        if (pos.section === n - 1 && page === pages - 1) c.fraction = 1;
        status.textContent = (n > 1 ? 'Part ' + (pos.section + 1) + '/' + n + ' · ' : '') + 'page ' + (page + 1) + '/' + pages;
      }
      slider.value = String(Math.round(c.fraction * 1000));
      if (lens) lens.refresh();
      c.save();
    }

    async function showPages() {
      const n = source.count;
      pos.section = Math.max(0, Math.min(n - 1, pos.section));
      /* In a spread the cover stands alone and pairs start on the second page. */
      if (prefs.spread && pos.section > 0 && pos.section % 2 === 0) pos.section--;
      const ids = [pos.section];
      if (prefs.spread && pos.section > 0 && pos.section + 1 < n) ids.push(pos.section + 1);
      const w = stage.clientWidth / ids.length, h = stage.clientHeight;
      const nodes = [];
      for (const i of ids) {
        const node = await source.render(i, w, h, prefs.fit, prefs.zoom);
        node.dataset.page = i;
        nodes.push(node);
      }
      if (current !== c) return;
      /* The cover is drawn at the size of the first page you read (the next page), so it fills the same page box
         as the document and does not look smaller or larger than the book it covers. */
      if (ids[0] === 0 && n > 1 && prefs.fit !== 'actual') {
        const ref = await pageSize(1, w, h);
        if (current !== c) return;
        if (ref) { nodes[0].style.width = ref.w + 'px'; nodes[0].style.height = ref.h + 'px'; nodes[0].style.maxWidth = 'none'; nodes[0].style.maxHeight = 'none'; nodes[0].style.objectFit = 'fill'; nodes[0].classList.add('rd-cover-page'); }
      }
      const wrap = el('div', { class: 'rd-pages fit-' + prefs.fit + (ids.length > 1 ? ' two' : '') });
      wrap.style.setProperty('--zoom', prefs.zoom);
      wrap.style.setProperty('--page-w', Math.floor(w) + 'px');
      wrap.style.setProperty('--page-h', h + 'px');
      wrap.append(...(rtl() ? nodes.reverse() : nodes));
      stage.replaceChildren(wrap);
      stage.scrollTop = 0;
      stage.scrollLeft = 0;
      report();
    }

    /* the on-screen size of page i in a box w × h with the current fit and zoom (cached) */
    const sizes = new Map();
    async function pageSize(i, w, h) {
      const key = i + '|' + Math.round(w) + 'x' + Math.round(h) + '|' + prefs.fit + '|' + prefs.zoom;
      if (sizes.has(key)) return sizes.get(key);
      let out = null;
      try {
        const node = await source.render(i, w, h, prefs.fit, prefs.zoom);
        let nw = 0, nh = 0;
        if (node.style && node.style.width && node.style.height) { out = { w: parseFloat(node.style.width), h: parseFloat(node.style.height) }; }
        else {
          const img = node.localName === 'img' ? node : node.querySelector && node.querySelector('img');
          if (img) { if (!img.naturalWidth) { try { await img.decode(); } catch (e) { /* not a picture */ } } nw = img.naturalWidth; nh = img.naturalHeight; }
          if (nw && nh) {
            const z = prefs.zoom, s = prefs.fit === 'width' ? (w * z) / nw : Math.min((w * z) / nw, (h * z) / nh);
            out = { w: Math.floor(nw * s), h: Math.floor(nh * s) };
          }
        }
      } catch (e) { out = null; }
      sizes.set(key, out);
      return out;
    }

    function layoutFrame() {
      const d = frame.contentDocument;
      const w = stage.clientWidth, h = stage.clientHeight;
      const gap = 48;
      const cols = prefs.spread && w > 700 ? 2 : 1;
      const width = Math.min(w - gap, cols * 680 + (cols - 1) * gap);
      const b = d.body.style;
      b.width = width + 'px';
      b.height = (h - 32) + 'px';
      b.columnWidth = Math.floor((width - (cols - 1) * gap) / cols) + 'px';
      b.columnGap = gap + 'px';
      b.fontSize = prefs.size + '%';
      /* The frame is only as wide as the visible columns, so the next ones are clipped. */
      frame.style.width = width + 'px';
      frame.style.marginLeft = Math.floor((w - width) / 2) + 'px';
      d.documentElement.style.setProperty('--page-h', (h - 40) + 'px');
      c.step = width + gap;
      b.transform = 'none';
      pages = Math.max(1, Math.round((d.body.scrollWidth + gap) / c.step));
    }
    function showColumn() {
      page = Math.max(0, Math.min(pages - 1, page));
      frame.contentDocument.body.style.transform = 'translateX(' + (-page * c.step) + 'px)';
      pos.frac = pages > 1 ? page / (pages - 1) : 0;
      report();
    }
    async function showSection(at) {
      pos.section = Math.max(0, Math.min(source.sections.length - 1, pos.section));
      if (loaded !== pos.section) {
        const html = await source.sections[pos.section].load();
        if (current !== c) return;
        const theme = getComputedStyle(box);
        const srcdoc = '<!doctype html><html><head><meta charset="utf-8">' +
          '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">' +
          '<style>' + html.css.replace(/<\/style/gi, '') + '</style>' +
          '<style>html{overflow:hidden;margin:0;background:' + theme.backgroundColor + '}' +
          'body{margin:0;padding:0;margin-top:16px;column-fill:auto;font-family:Georgia,serif;line-height:1.55;overflow-wrap:break-word;color:' + theme.color + ';position:static}' +
          'img,svg,table{max-width:100%!important;max-height:var(--page-h)!important;height:auto;break-inside:avoid}' +
          'pre,.plain{white-space:pre-wrap}' +
          /* a cover (a page that is only a picture) fills the same page box as the text pages */
          'body.rd-cover{display:flex;align-items:center;justify-content:center}body.rd-cover *{margin:0!important;padding:0!important;max-width:100%!important}' +
          'body.rd-cover>*{width:100%}body.rd-cover img,body.rd-cover svg{width:100%!important;height:var(--page-h)!important;max-height:var(--page-h)!important;display:block;margin:0 auto!important;object-fit:contain}</style></head><body>' + html.body + '</body></html>';
        frame = el('iframe', { sandbox: 'allow-same-origin', title: 'Book page', tabindex: '-1' });
        const ready = new Promise((r) => frame.addEventListener('load', r, { once: true }));
        frame.srcdoc = srcdoc;
        stage.replaceChildren(frame,
          el('button', { type: 'button', class: 'rd-tap left', 'aria-label': 'Previous page', onclick: () => turn(-1) }),
          el('button', { type: 'button', class: 'rd-tap right', 'aria-label': 'Next page', onclick: () => turn(1) }));
        await ready;
        if (current !== c) return;
        loaded = pos.section;
      }
      const fd = frame.contentDocument;
      const pics = fd.body.querySelectorAll('img, svg, image');
      fd.body.classList.toggle('rd-cover', pics.length > 0 && pics.length <= 2 && fd.body.textContent.trim().length < 40);
      layoutFrame();
      if (at && at.anchor) {
        const d = frame.contentDocument;
        const t = at.attr && at.attr !== 'id' ? d.querySelector('[' + at.attr + '="' + CSS.escape(at.anchor) + '"]') : d.getElementById(at.anchor);
        page = t ? Math.floor((t.getBoundingClientRect().left - frame.contentDocument.body.getBoundingClientRect().left) / c.step) : 0;
      } else page = Math.round(pos.frac * (pages - 1));
      showColumn();
    }

    const show = (at) => (isPaged() ? showPages() : showSection(at));
    const go = (section, frac, anchor, attr) => queue(() => { pos.section = section; pos.frac = frac || 0; return show({ anchor, attr }); });
    function turn(dir) {
      if (!source) return;
      queue(() => {
        if (isPaged()) {
          const step = prefs.spread && (pos.section > 0 || dir < 0) ? 2 : 1;
          const next = pos.section + dir * step;
          if (next >= source.count) return null;
          pos.section = Math.max(0, next);
          return showPages();
        }
        if (page + dir >= 0 && page + dir < pages) { page += dir; return showColumn(); }
        if (pos.section + dir < 0 || pos.section + dir >= source.sections.length) return null;
        pos.section += dir;
        pos.frac = dir > 0 ? 0 : 1;
        return showSection();
      });
    }
    const redraw = () => queue(() => show());

    function panel(title, rows, empty) {
      side.replaceChildren(el('h3', { text: title }));
      if (!rows.length) side.append(el('p', { class: 'rd-none', text: empty }));
      else side.append(...rows);
      side.hidden = false;
    }
    let openPanel = '';
    function togglePanel(which) {
      if (openPanel === which && !side.hidden) { side.hidden = true; openPanel = ''; redraw(); return; }
      openPanel = which;
      const jump = (label, fn, depth) => { const b = el('button', { type: 'button', class: 'rd-item', text: label, onclick: fn }); b.style.paddingLeft = (8 + (depth || 0) * 14) + 'px'; return b; };
      if (which === 'toc') {
        panel('Contents', source.toc.map((t) => jump(t.title, () => go(t.section, 0, t.anchor, t.attr), t.depth)), 'This file has no table of contents.');
      } else {
        const rows = bookmarks.map((m, i) => el('div', { class: 'rd-mark' }, jump(m.label, () => go(m.section, m.frac)),
          btn('✕', 'Delete bookmark', () => { bookmarks.splice(i, 1); c.save(); openPanel = ''; togglePanel('marks'); })));
        const add = btn('+ Bookmark this page', 'Add bookmark', () => {
          bookmarks.push({ section: pos.section, frac: pos.frac, label: status.textContent + ' · ' + Math.round(c.fraction * 100) + '%' });
          c.save(); openPanel = ''; togglePanel('marks');
        });
        panel('Bookmarks', [add, ...rows], '');
      }
      redraw();
    }

    c.onKey = (e) => {
      if (c.min) return;
      if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.key !== 'Escape') return;
      const map = { ArrowRight: rtl() ? -1 : 1, ArrowLeft: rtl() ? 1 : -1, PageDown: 1, PageUp: -1, ' ': 1 };
      if (e.key === 'Escape') { if (lens && lens.on) setLens(false); else close(); }
      else if ((e.key === 'z' || e.key === 'Z') && !e.ctrlKey && !e.metaKey && !e.altKey && lens) setLens(!lens.on);
      else if (map[e.key] && source) turn(map[e.key]);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    let timer = 0;
    c.onResize = () => { clearTimeout(timer); timer = setTimeout(() => { if (source) redraw(); }, 150); };
    window.addEventListener('keydown', c.onKey, true);
    window.addEventListener('resize', c.onResize);
    let touch = null;
    stage.addEventListener('touchstart', (e) => { touch = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      if (touch == null || stage.scrollWidth > stage.clientWidth + 2) return;
      const dx = e.changedTouches[0].clientX - touch;
      if (Math.abs(dx) > 50) turn((dx < 0 ? 1 : -1) * (rtl() ? -1 : 1));
    }, { passive: true });

    try {
      source = await openSource(opts.name, opts.blob);
      if (current !== c) { if (source.destroy) source.destroy(); return; }
      if (opts.cover && source.count != null) {
        source = withCover(source, opts.cover);
        if (!saved.withCover && pos.section > 0) pos.section++;   // a place saved before the cover page was added
      }
      c.source = source;
    } catch (e) { fail(e); return; }

    tools.append(btn('Contents', 'Table of contents', () => togglePanel('toc')), btn('Bookmarks', 'Bookmarks', () => togglePanel('marks')));
    const toggle = (label, key, value) => {
      const b = btn(label, label, () => { prefs[key] = !value(); b.setAttribute('aria-pressed', String(value())); redraw(); });
      b.setAttribute('aria-pressed', String(value()));
      return b;
    };
    if (isPaged()) {
      const fit = el('select', { 'aria-label': 'Fit', onchange: (e) => { prefs.fit = e.target.value; redraw(); } },
        el('option', { value: 'page', text: 'Fit page' }), el('option', { value: 'width', text: 'Fit width' }), el('option', { value: 'actual', text: 'Actual size' }));
      fit.value = prefs.fit;
      const level = btn('', 'Reset zoom to 100%', () => setZoom(1));
      const setZoom = (z) => {
        prefs.zoom = Math.max(0.4, Math.min(5, z));
        level.textContent = Math.round(prefs.zoom * 100) + '%';
        redraw();
      };
      level.textContent = Math.round(prefs.zoom * 100) + '%';
      zoombar.append(fit, btn('−', 'Zoom out', () => setZoom(prefs.zoom / 1.2)), level, btn('+', 'Zoom in', () => setZoom(prefs.zoom * 1.2)));
      tools.append(toggle('Two pages', 'spread', () => prefs.spread), toggle('Right to left', 'rtl', rtl));
    } else {
      const level = btn('', 'Reset text size to 100%', () => setSize(100));
      const setSize = (s) => {
        prefs.size = Math.max(70, Math.min(220, s));
        level.textContent = prefs.size + '%';
        redraw();
      };
      level.textContent = prefs.size + '%';
      zoombar.append(btn('A−', 'Smaller text', () => setSize(prefs.size - 10)), level, btn('A+', 'Larger text', () => setSize(prefs.size + 10)));
      tools.append(toggle('Two pages', 'spread', () => prefs.spread));
    }
    if (root.FileCraftMagnifier) {
      lens = root.FileCraftMagnifier(view, stage, { level: () => prefs.mag, detail: source.detail });
      lensButton = btn('', 'Magnifier (Z)', () => setLens(!lens.on));
      lensButton.setAttribute('aria-pressed', 'false');
      lensButton.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="6.5" cy="6.5" r="4.5"/><path d="M10 10l4.5 4.5"/></svg>';
      const power = el('select', { 'aria-label': 'Magnifier strength', title: 'Magnifier strength', onchange: (e) => { prefs.mag = Number(e.target.value); lens.refresh(); c.save(); } },
        ...[1.5, 2, 2.5, 3, 4].map((m) => el('option', { value: String(m), text: m + '×' })));
      power.value = String(prefs.mag);
      zoombar.append(lensButton, power);
    }
    goto.placeholder = isPaged() ? 'Page' : '%';
    goto.title = isPaged() ? 'Type a page number (1–' + source.count + ') and press Enter' : 'Type how far in (0–100 %) and press Enter';
    goto.max = isPaged() ? String(source.count) : '100';
    goto.addEventListener('change', () => {
      const v = Number(goto.value);
      if (!goto.value || !Number.isFinite(v)) return;
      if (isPaged()) go(Math.max(0, Math.min(source.count - 1, Math.round(v) - 1)), 0);
      else { const x = Math.min(source.sections.length - 0.001, Math.max(0, Math.min(100, v)) / 100 * source.sections.length); go(Math.floor(x), x % 1); }
      goto.value = '';
    });
    slider.addEventListener('change', () => {
      const f = Number(slider.value) / 1000;
      if (isPaged()) go(Math.round(f * (source.count - 1)), 0);
      else {
        const x = Math.min(source.sections.length - 0.001, f * source.sections.length);
        go(Math.floor(x), x % 1);
      }
    });
    await queue(() => show());
  }

  root.FileCraftReader = { open, close, openSource, clean, drmOf };
})(window);
