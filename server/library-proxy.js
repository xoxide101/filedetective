/* Relay for Library mode: fetches from a library server the user connected when the
   browser is blocked by CORS. Read-only (GET), and usable only by FileCraft's own
   page on this computer. */
'use strict';

const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const { pipeline } = require('stream/promises');

const LIMIT = 4 * 1024 * 1024 * 1024;
const FORWARD = ['authorization', 'accept', 'x-plex-token'];
const LOOPBACK_HOST = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])(:\d+)?$/i;

const fail = (status, message) => Object.assign(new Error(message), { status });
const isLoopbackAddress = (a) => /^(::1|(::ffff:)?127\.)/.test(a || '');
/* Link-local addresses include cloud metadata services; never a library server. */
const isLinkLocal = (a) => /^(::ffff:)?169\.254\./i.test(a) || /^fe[89ab]/i.test(a);

function assertAllowed(req) {
  const host = String(req.headers.host || '');
  const origin = req.headers.origin;
  let sameOrigin = true;
  if (origin) { try { sameOrigin = new URL(origin).host === host; } catch (e) { sameOrigin = false; } }
  if (req.headers['x-filecraft-library'] !== '1' || !sameOrigin || !LOOPBACK_HOST.test(host) || !isLoopbackAddress(req.socket.remoteAddress)) {
    throw fail(403, 'The relay only serves FileCraft on this computer.');
  }
}

function parseTarget(raw) {
  let u;
  try { u = new URL(raw); } catch (e) { throw fail(400, 'Bad address.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw fail(400, 'Only http and https addresses can be relayed.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && isLinkLocal(host)) throw fail(400, 'That address is not allowed.');
  return u;
}

function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, options, (err, address, family) => {
    const list = Array.isArray(address) ? address.map((a) => a.address) : [address];
    if (!err && list.some(isLinkLocal)) return callback(fail(400, 'That address is not allowed.'));
    callback(err, address, family);
  });
}

function request(url, headers) {
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).get(url, { headers, lookup: safeLookup }, resolve);
    req.setTimeout(30000, () => req.destroy(fail(504, 'The library server did not answer.')));
    req.on('error', (e) => reject(e.status ? e : fail(502, 'Could not reach the library server (' + (e.code || e.message) + ').')));
  });
}

async function relay(req, res, body) {
  assertAllowed(req);
  let url = parseTarget(body && body.url);
  const headers = {};
  for (const [k, v] of Object.entries((body && body.headers) || {})) {
    if (FORWARD.includes(k.toLowerCase()) && typeof v === 'string') headers[k.toLowerCase()] = v;
  }
  let up = null;
  for (let hop = 0; ; hop++) {
    up = await request(url, headers);
    if (![301, 302, 303, 307, 308].includes(up.statusCode) || !up.headers.location) break;
    up.resume();
    if (hop >= 4) throw fail(502, 'Too many redirects.');
    const next = parseTarget(new URL(up.headers.location, url).href);
    if (next.origin !== url.origin) { delete headers.authorization; delete headers['x-plex-token']; }
    url = next;
  }
  if (Number(up.headers['content-length']) > LIMIT) { up.destroy(); throw fail(502, 'That file is too large to relay.'); }
  /* Served as an opaque download so relayed content can never run in FileCraft's origin. */
  const out = {
    'Content-Type': /json/i.test(up.headers['content-type'] || '') ? 'application/json' : 'application/octet-stream',
    'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
  };
  if (up.headers['content-length']) out['Content-Length'] = up.headers['content-length'];
  res.writeHead(up.statusCode, out);
  let size = 0;
  up.on('data', (c) => { size += c.length; if (size > LIMIT) up.destroy(); });
  await pipeline(up, res).catch(() => {});
}

/* One "bytes=a-b" range, so media players can seek. Returns null for the whole file. */
function byteRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || ''));
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? { invalid: true } : { start, end };
}

module.exports = { relay, byteRange, assertAllowed };
