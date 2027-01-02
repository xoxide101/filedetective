/* Reads the picture addresses on one public web page, and fetches one picture, for "Find artwork".
   Only when the person asks. Public addresses only, robots.txt is obeyed, no cookies or sign-ins,
   one request at a time per site, and a refusal from a site is final. */
'use strict';

const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const { assertAllowed } = require('./library-proxy');

const PAGE_LIMIT = 3 * 1024 * 1024;
const IMAGE_LIMIT = 25 * 1024 * 1024;
const ROBOTS_LIMIT = 512 * 1024;
const GAP_MS = 1500;
const AGENT = 'FileCraft/1.0 (personal artwork lookup; one request at a time)';
const IMAGE_TYPE = /^image\/(jpeg|png|webp|gif|avif)\b/i;

const fail = (status, message) => Object.assign(new Error(message), { status });

const blocked = new net.BlockList();
/* Ranges that are not the public internet, in short CIDR form. */
for (const range of '0/8 10/8 100.64/10 127/8 169.254/16 172.16/12 192.0.0/24 192.168/16 198.18/15 224/3'.split(' ')) {
  const [start, bits] = range.split('/');
  blocked.addSubnet((start + '.0.0.0').split('.').slice(0, 4).join('.'), Number(bits), 'ipv4');
}
/* IPv6: only global unicast (2000::/3) is public; tunnels that can carry private IPv4 are refused. */
const global6 = new net.BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
for (const [a, n] of [['2001::', 32], ['2002::', 16]]) blocked.addSubnet(a, n, 'ipv6');
const isPublic = (a) => (net.isIP(a) === 4 ? !blocked.check(a, 'ipv4') : net.isIP(a) === 6 && global6.check(a, 'ipv6') && !blocked.check(a, 'ipv6'));

/* Robots rules for us: our own group if there is one, else "*". The longest matching rule wins. */
function robotsAllows(text, path) {
  const groups = [];
  let group = null, naming = false;
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z-]+)\s*:\s*([^#]*)/.exec(line);
    if (!m) continue;
    const field = m[1].toLowerCase(), value = m[2].trim();
    if (field === 'user-agent') {
      if (!naming) groups.push(group = { agents: [], rules: [] });
      group.agents.push(value.toLowerCase());
      naming = true;
    } else if (group && (field === 'allow' || field === 'disallow')) {
      naming = false;
      if (value) group.rules.push({ allow: field === 'allow', value });
    } else naming = false;
  }
  let mine = groups.filter((g) => g.agents.includes('filecraft'));
  if (!mine.length) mine = groups.filter((g) => g.agents.includes('*'));
  let best = null;
  for (const r of mine.flatMap((g) => g.rules)) {
    const anchored = r.value.endsWith('$');
    const body = (anchored ? r.value.slice(0, -1) : r.value).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    if (!new RegExp('^' + body + (anchored ? '$' : '')).test(path)) continue;
    if (!best || r.value.length > best.value.length || (r.value.length === best.value.length && r.allow)) best = r;
  }
  return !best || best.allow;
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/* Picture addresses named in the page's own markup: its social preview first, then images, largest srcset entry. */
function imagesIn(html, base) {
  const out = [], seen = new Set();
  const src = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '');
  const add = (href, alt) => {
    let u;
    try { u = new URL(decode(href.trim()), base); } catch (e) { return; }
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || /\.svg$/i.test(u.pathname) || seen.has(u.href) || out.length >= 60) return;
    seen.add(u.href);
    out.push({ url: u.href, alt: decode(alt || '').slice(0, 120) });
  };
  const attrs = (tag) => {
    const a = {};
    for (const m of tag.matchAll(/([A-Za-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) a[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4];
    return a;
  };
  const tags = src.match(/<(meta|link|img|source|a)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi) || [];
  for (const t of tags) {
    const a = attrs(t);
    if (/^<meta/i.test(t) && /^(og:image(:url|:secure_url)?|twitter:image)$/i.test(a.property || a.name || '')) add(a.content || '', 'Page preview');
    if (/^<link/i.test(t) && /\bimage_src\b/i.test(a.rel || '')) add(a.href || '', 'Page preview');
  }
  for (const t of tags) {
    const a = attrs(t);
    if (/^<a\b/i.test(t)) { if (/\.(jpe?g|png|webp)(\?|$)/i.test(a.href || '')) add(a.href, a.title); continue; }
    if (!/^<(img|source)/i.test(t)) continue;
    const set = (a.srcset || a['data-srcset'] || '').split(/,\s+/).map((s) => s.trim().split(/\s+/)).filter((s) => s[0]);
    set.sort((x, y) => parseFloat(y[1] || '0') - parseFloat(x[1] || '0'));
    const one = (set[0] && set[0][0]) || a['data-src'] || a.src || '';
    if (one && !/^data:/i.test(one)) add(one, a.alt);
  }
  return out;
}

function createArtPages(options) {
  const allowed = (options && options.isPublic) || isPublic;
  const gap = options && options.gap != null ? options.gap : GAP_MS;
  const turns = new Map(); // host -> promise of its last turn

  /* Checked when the socket connects, so a name cannot answer differently after the check. */
  function lookup(hostname, opts, callback) {
    dns.lookup(hostname, opts, (err, address, family) => {
      const list = Array.isArray(address) ? address.map((a) => a.address) : [address];
      if (!err && !list.every(allowed)) return callback(fail(400, 'Only public web addresses can be read.'));
      callback(err, address, family);
    });
  }

  function parse(raw) {
    let u;
    try { u = new URL(raw); } catch (e) { throw fail(400, 'Bad address.'); }
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) throw fail(400, 'Only plain http and https addresses can be read.');
    if (net.isIP(host) && !allowed(host)) throw fail(400, 'Only public web addresses can be read.');
    return u;
  }

  function wait(host) {
    const before = turns.get(host) || Promise.resolve();
    const mine = before.then(() => new Promise((r) => setTimeout(r, gap)));
    turns.set(host, mine);
    return before;
  }

  async function request(url, limit, accept) {
    await wait(url.host);
    return new Promise((resolve, reject) => {
      const req = (url.protocol === 'https:' ? https : http).get(url, { headers: { 'User-Agent': AGENT, Accept: accept }, lookup }, (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size > limit) { req.destroy(); reject(fail(502, 'That is too large to read.')); } else chunks.push(c);
        });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on('error', () => reject(fail(502, 'The site stopped answering.')));
      });
      const timer = setTimeout(() => req.destroy(fail(504, 'The site did not answer.')), 20000);
      req.on('close', () => clearTimeout(timer));
      req.on('error', (e) => reject(e.status ? e : fail(502, 'Could not reach the site (' + (e.code || e.message) + ').')));
    });
  }

  const robotsCache = new Map(); // origin -> { at, res }

  async function checkRobots(url) {
    let kept = robotsCache.get(url.origin);
    if (!kept || Date.now() - kept.at > 10 * 60 * 1000) {
      kept = { at: Date.now(), res: await fetchFollow(new URL('/robots.txt', url), ROBOTS_LIMIT, 'text/plain', false) };
      if (kept.res.status < 500 && kept.res.status !== 429) robotsCache.set(url.origin, kept);
    }
    const { res } = kept;
    if (res.status >= 500 || res.status === 429) throw fail(502, 'The site’s robots.txt could not be read, so the page was left alone.');
    if (res.status === 200 && !robotsAllows(res.body.toString('utf8'), url.pathname + url.search)) {
      throw fail(403, 'This site asks programs not to read that address (robots.txt). Open it in your browser and drag the picture here instead.');
    }
  }

  async function fetchFollow(url, limit, accept, robots) {
    for (let hop = 0; hop < 5; hop++) {
      if (robots) await checkRobots(url);
      const res = await request(url, limit, accept);
      if (![301, 302, 303, 307, 308].includes(res.status) || !res.headers.location) return Object.assign(res, { url });
      url = parse(new URL(res.headers.location, url).href);
    }
    throw fail(502, 'Too many redirects.');
  }

  async function get(raw, limit, accept, type, wrongType) {
    const res = await fetchFollow(parse(raw), limit, accept, true);
    if ([401, 402, 403, 429, 451].includes(res.status)) throw fail(502, 'The site refused (HTTP ' + res.status + '). Open it in your browser instead.');
    if (res.status !== 200) throw fail(502, 'The site answered with HTTP ' + res.status + '.');
    if (!type.test(res.headers['content-type'] || '')) throw fail(415, wrongType);
    return res;
  }

  async function page(raw) {
    const res = await get(raw, PAGE_LIMIT, 'text/html', /^(text\/html|application\/xhtml)/i, 'That address is not a web page.');
    return { url: res.url.href, images: imagesIn(res.body.toString('utf8'), res.url.href) };
  }

  async function image(raw) {
    const res = await get(raw, IMAGE_LIMIT, 'image/*', IMAGE_TYPE, 'That address is not a picture.');
    return { type: IMAGE_TYPE.exec(res.headers['content-type'])[0].toLowerCase(), body: res.body };
  }

  /* Album art from Deezer's public search API, which does not let a web page call it itself.
     One fixed address; only the search words change. */
  async function deezer(q) {
    const url = new URL('https://api.deezer.com/search/album?limit=12');
    url.searchParams.set('q', String(q || '').slice(0, 200));
    const res = await request(url, ROBOTS_LIMIT, 'application/json');
    if (res.status !== 200) throw fail(502, 'Deezer answered with HTTP ' + res.status + '.');
    return res.body.toString('utf8');
  }

  /* One book's record from the Library of Congress catalogue, which only answers over plain http.
     One fixed address; only a digits-only ISBN changes. */
  async function congress(isbn) {
    const digits = String(isbn || '');
    if (!/^(\d{9}[\dX]|\d{13})$/.test(digits)) throw fail(400, 'Bad ISBN.');
    const url = new URL('http://lx2.loc.gov:210/lcdb?version=1.1&operation=searchRetrieve&maximumRecords=1&recordSchema=mods');
    url.searchParams.set('query', 'bath.isbn=' + digits);
    const res = await request(url, ROBOTS_LIMIT, 'text/xml');
    if (res.status !== 200) throw fail(502, 'The Library of Congress answered with HTTP ' + res.status + '.');
    return res.body.toString('utf8');
  }

  /* POST /api/art-page, /api/art-image, /api/art-deezer and /api/art-ddc, for FileCraft's own page on this computer only. */
  async function handle(req, res, kind, body) {
    assertAllowed(req);
    const head = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
    if (kind === 'page' || kind === 'deezer') {
      const text = kind === 'page' ? JSON.stringify(await page(body && body.url)) : await deezer(body && body.q);
      res.writeHead(200, Object.assign(head, { 'Content-Type': 'application/json; charset=utf-8' }));
      return res.end(text);
    }
    if (kind === 'ddc') {
      const xml = await congress(body && body.isbn);
      res.writeHead(200, Object.assign(head, { 'Content-Type': 'text/plain; charset=utf-8' }));
      return res.end(xml);
    }
    const got = await image(body && body.url);
    res.writeHead(200, Object.assign(head, { 'Content-Type': got.type, 'Content-Length': got.body.length, 'Content-Disposition': 'attachment' }));
    return res.end(got.body);
  }

  return { page, image, handle, congress };
}

module.exports = { createArtPages, isPublic, robotsAllows, imagesIn };
