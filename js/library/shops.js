/* FileCraft — shop and library-catalogue engines for Find better art (ported from fdcraft/tools/coverfind.js).
   One module for the page and for FileCraft's server on this computer: each engine has a fixed address
   (only the search words change) and a reader that turns the shop's answer into picture results.
   Papercut / PCL's store answers web pages directly; the others only answer FileCraft's server. */
(function (root) {
  'use strict';

  const enc = encodeURIComponent;
  const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, '\u2019').replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\\u0026/g, '&');
  const text = (s) => decode(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  const label = (name, by, year) => [name, by ? '· ' + by : '', year ? '(' + year + ')' : ''].filter(Boolean).join(' ');
  const result = (shop, name, by, year, image, link, type) => ({ thumb: image, image, type: type || 'cover', label: label(name, by, year), name, by: by || '', year: year || '', credit: shop + ': ' + link, link });

  /* The engines: id, name, address for the words, and whether a web page may ask the shop itself. */
  const ENGINES = {
    pcl: { name: 'Papercut / PCL (Complete Manuals)', direct: true, url: () => 'https://pclpublications.myshopify.com/products.json?limit=250' },
    pclmags: { name: 'Papercut on Pocketmags', url: (q, p) => 'https://www.pocketmags.com/publisher/papercut-ltd' + (p > 1 ? '?p=' + p : '') },
    pocketmags: { name: 'Pocketmags (magazines)', url: (q) => 'https://api.pocketmags.com/api/search?q=' + enc(q) + '&region=us' },
    barnesnoble: { name: 'Barnes & Noble', url: (q) => 'https://www.barnesandnoble.com/search?q=' + enc(q) },
    amazon: { name: 'Amazon', url: (q) => 'https://www.amazon.com/s?k=' + enc(q) },
    overdrive: { name: 'OverDrive / Libby', url: (q, p, kind) => 'https://www.overdrive.com/search?q=' + enc(q) + (kind === 'magazine' ? '&f-formatClassification=Magazine' : '') },
  };

  function amazon(html, limit = 12) {
    const out = [], seen = new Set(), re = /data-asin="([A-Z0-9]{10})"[^>]*data-component-type="s-search-result"/g;
    let m;
    while ((m = re.exec(html)) && out.length < limit) {
      if (seen.has(m[1])) continue;
      const img = (html.slice(m.index, m.index + 15000).match(/<img[^>]+class="[^"]*s-image[^"]*"[^>]*>/) || [''])[0];
      const src = (img.match(/\ssrc="(https:\/\/m\.media-amazon\.com\/images\/[^"]+)"/) || [])[1];
      if (!src) continue;
      seen.add(m[1]);
      out.push(result('Amazon', decode((img.match(/\salt="([^"]{2,200})"/) || [])[1] || 'Amazon item ' + m[1]), '', '', src.replace(/\._[^/]*_\./, '.'), 'https://www.amazon.com/dp/' + m[1]));
    }
    return out;
  }

  function barnesNoble(html, limit = 12) {
    const s = String(html).replace(/\\+"/g, '"');
    const starts = [...s.matchAll(/"projects\/\d+\/locations\/global\/catalogs\/default_catalog\/branches\/0\/products\/(\d+)"/g)].map((m) => m.index);
    const out = [], seen = new Set();
    for (let k = 0; k < starts.length && out.length < limit; k++) {
      const chunk = s.slice(starts[k], Math.min(k + 1 < starts.length ? starts[k + 1] : s.length, starts[k] + 20000));
      const isbn = (chunk.match(/\/w\/(\d{10,13})\/\d+/) || [])[1];
      if (!isbn || seen.has(isbn)) continue;
      const img = (chunk.match(new RegExp('https://cdn\\.shopify\\.com/s/files/[^"\\\\ ]+/' + isbn + '_p0\\.(?:jpg|jpeg|png|webp)(?:\\?v=\\d+)?')) || [])[0];
      if (!img) continue;
      const title = (chunk.match(/(?:"categories",)?\[\d+\](?:,"attributes")?,"((?:[^"\\]|\\.)*)"/) || [])[1];
      const names = [...chunk.matchAll(/"fullName":"([^"]+)","jobName":"([^"]+)"/g)].filter((m) => /author|contributor|illustrator/i.test(m[2])).map((m) => m[1]);
      const year = (chunk.match(/"(?:publicationDate[^,]*,)?((?:19|20)\d{2})-\d{2}-\d{2}T/) || [])[1];
      seen.add(isbn);
      const r = result('Barnes & Noble', decode(title || 'Barnes & Noble item ' + isbn), [...new Set(names)].join(', '), year, decode(img), 'https://www.barnesandnoble.com/w/' + isbn + '/' + isbn);
      r.isbn = isbn;
      out.push(r);
    }
    return out;
  }

  function overDrive(html, limit = 12) {
    const out = [], seen = new Set();
    for (const row of String(html).match(/<li class="title-result-row"[\s\S]*?<\/li>/g) || []) {
      if (out.length >= limit) break;
      const href = (row.match(/href="(\/media\/[^"]+)"/) || [])[1];
      const title = text((row.match(/title-result-row__title[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/) || [])[1]);
      const cover = (row.match(/\ssrc="(https:\/\/img\d*\.od-cdn\.com\/[^"]+)"/) || [])[1];
      if (!title || !href || !cover || seen.has(href)) continue;
      seen.add(href);
      const who = [...String((row.match(/<p class="title-result-row__creator">([\s\S]*?)<\/p>/) || [])[1] || '').matchAll(/([^<>]+?)\s*<span class="title-result-row__creator-role">Author<\/span>/gi)].map((m) => text(m[1]));
      const year = (row.match(/title-result-row__publication-date">\((\d{4})\)/) || [])[1];
      const kind = (row.match(/type-icon icon-([a-z-]+)"/) || [])[1];
      out.push(result('OverDrive', title, who.join(', '), year, decode(cover), 'https://www.overdrive.com' + href, kind === 'magazine' ? 'magazine' : 'cover'));
    }
    return out;
  }

  function pocketMags(data, limit = 12) {
    return ((data && data.results) || []).slice(0, limit).map((r) => {
      const set = String((r.image && r.image.srcset) || '').split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean);
      const big = set[set.length - 1] || (r.image && r.image.src) || r.coverURL;
      return big && r.titleSlugUrl ? result('Pocketmags', text(r.titleName), '', '', big, 'https://pocketmags.com/us/' + r.titleSlugUrl, 'magazine') : null;
    }).filter(Boolean);
  }

  /* Papercut / PCL: the whole catalogue comes back at once, so we keep the titles that share the words. */
  function pclShop(data) {
    return ((data && data.products) || []).flatMap((p) => {
      const imgs = p.images || [];
      if (!imgs[0]) return [];
      const link = 'https://pclpublications.myshopify.com/products/' + p.handle;
      const year = p.published_at ? String(p.published_at).slice(0, 4) : '';
      const front = result('Papercut / PCL', decode(p.title), '', year, imgs[0].src, link, /print/i.test(p.product_type || '') ? 'printed book' : 'magazine');
      front.hay = [p.title, (p.tags || []).join(' '), text(p.body_html).slice(0, 300)].join(' ');
      if (!imgs[1]) return [front];
      return [front, Object.assign({}, front, { thumb: imgs[1].src, image: imgs[1].src, type: 'back cover', label: front.label + ' (back cover)' })];
    });
  }
  function pclListing(html) {
    const out = [], re = /<a href="\/([a-z0-9-]+)"[^>]*class="cover__link"[\s\S]*?<img class="cover__img" src="([^"]+)"[^>]*srcset="([^"]*)"[^>]*>[\s\S]*?<span class="cover__name"[^>]*>([\s\S]*?)<\/span>/g;
    let m;
    while ((m = re.exec(String(html || '')))) {
      const set = m[3].split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean);
      const r = result('Papercut on Pocketmags', text(m[4]), '', '', set[set.length - 1] || m[2], 'https://pocketmags.com/us/' + m[1], 'magazine');
      r.hay = r.name;
      out.push(r);
    }
    return out;
  }
  const STOP = /^(the|a|an|of|and|or|for|in|on|to|with|complete|manual|guide)$/;
  function matching(items, q, limit = 12) {
    const words = String(q || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.test(w));
    if (!words.length) return [];
    return items.map((it) => {
      const title = it.name.toLowerCase(), hay = String(it.hay || '').toLowerCase();
      const inTitle = words.filter((w) => title.includes(w)).length, inAll = words.filter((w) => hay.includes(w)).length;
      return { it, s: inAll / words.length < 0.5 ? -1 : inTitle / words.length + 0.5 * inAll / words.length };
    }).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).slice(0, limit).map((x) => { const { hay, ...r } = x.it; return r; });
  }

  /* Read an engine's answer (text or parsed JSON) into results. */
  function read(id, body, q, limit) {
    if (id === 'amazon') return amazon(body, limit);
    if (id === 'barnesnoble') return barnesNoble(body, limit);
    if (id === 'overdrive') return overDrive(body, limit);
    if (id === 'pocketmags') return pocketMags(typeof body === 'string' ? JSON.parse(body) : body, limit);
    if (id === 'pcl') return matching(pclShop(typeof body === 'string' ? JSON.parse(body) : body), q, limit);
    if (id === 'pclmags') return matching([].concat(body).flatMap(pclListing), q, limit);
    throw new Error('Unknown engine ' + id);
  }
  const blocked = (html) => /captcha|automated access|robot check/i.test(String(html).slice(0, 30000));

  const api = { ENGINES, read, blocked, amazon, barnesNoble, overDrive, pocketMags, pclShop, pclListing, matching };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftShops = api;
})(typeof window !== 'undefined' ? window : globalThis);
