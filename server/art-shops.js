/* Shop and library-catalogue searches for "Find better art" (Papercut / PCL, Pocketmags, Barnes & Noble,
   Amazon, OverDrive). These sites do not let a web page ask them, so FileCraft's page on this computer asks here.
   Each engine has one fixed address; only the search words change. Results are read by js/library/shops.js. */
'use strict';

const { execFile } = require('child_process');
const { assertAllowed } = require('./library-proxy');
const Shops = require('../js/library/shops.js');

const BROWSER = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
};
const fail = (status, message) => Object.assign(new Error(message), { status });

async function fetchText(url, ms = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { const r = await fetch(url, { headers: BROWSER, signal: ctrl.signal, redirect: 'follow' }); return r.ok ? await r.text() : ''; }
  catch (e) { return ''; } finally { clearTimeout(t); }
}
/* Some shops turn Node's own fetch away but answer curl (built into Windows 10 and later). */
function curlText(url, ms = 20000) {
  return new Promise((resolve) => execFile(process.platform === 'win32' ? 'curl.exe' : 'curl',
    ['-s', '-L', '--compressed', '--max-time', String(Math.ceil(ms / 1000)), '-A', BROWSER['User-Agent'], '-H', 'Accept: ' + BROWSER.Accept, '-H', 'Accept-Language: ' + BROWSER['Accept-Language'], url],
    { maxBuffer: 8 * 1024 * 1024, timeout: ms + 5000, windowsHide: true }, (err, out) => resolve(err && !out ? '' : String(out || ''))));
}

let pclPages = { at: 0, pages: [] };
async function search(id, q, kind) {
  const engine = Shops.ENGINES[id];
  if (!engine) throw fail(400, 'Unknown engine.');
  const words = String(q || '').slice(0, 200).trim();
  if (!words) throw fail(400, 'No search words.');
  if (id === 'pclmags') {   // the whole Papercut list, two pages, kept for ten minutes
    if (!pclPages.pages.length || Date.now() - pclPages.at > 600000) pclPages = { at: Date.now(), pages: (await Promise.all([1, 2].map((p) => fetchText(engine.url('', p))))).filter(Boolean) };
    if (!pclPages.pages.length) throw fail(502, 'Pocketmags did not answer.');
    return Shops.read(id, pclPages.pages, words, 12);
  }
  const url = engine.url(words, 1, kind);
  let body = id === 'amazon' ? await curlText(url) : await fetchText(url);
  if (!body || (id !== 'pocketmags' && id !== 'pcl' && !Shops.read(id, body, words, 1).length)) body = (id === 'amazon' ? await fetchText(url) : await curlText(url)) || body;
  if (!body) throw fail(502, engine.name + ' did not answer.');
  if (Shops.blocked(body)) throw fail(502, engine.name + ' asked for a robot check this time. Try again later.');
  return Shops.read(id, body, words, 12);
}

/* POST /api/art-shop { engine, q, kind }, for FileCraft's own page on this computer only. */
async function handle(req, res, body) {
  assertAllowed(req);
  const results = await search(body && body.engine, body && body.q, body && body.kind);
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ results }));
}

module.exports = { search, handle };
