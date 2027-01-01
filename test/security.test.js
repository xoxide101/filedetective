'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const LAN_V4 = /(?:^|[^\d.])(?:192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(?![\d.])/;

test('no private LAN address in the current app, server, docs, page or README files (Build 98)', () => {
  const files = ['index.html', 'app.css', 'README.md', 'VERSION', 'build.json'];
  const top = (dir, re) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      if (e.isFile() && re.test(e.name)) files.push(dir + '/' + e.name);
    }
  };
  top('js', /\.(js|json|html|css)$/);
  top('server', /\.(js|json|html)$/);
  top('docs', /\.(md|html)$/);
  for (const f of ['js/tagwrite.js', 'js/albums.js', 'js/catalog.js', 'js/catalog-browser.js']) assert.ok(files.includes(f), 'scan includes ' + f);
  for (const f of files) {
    const lines = read(f).split('\n');
    lines.forEach((line, i) => {
      assert.ok(!LAN_V4.test(line), 'private LAN address in ' + f + ' line ' + (i + 1));
    });
  }
  const app = read('js/app.js');
  assert.ok(app.includes('fileserver') && read('js/catalog.js').includes('fileserver'), 'generic example server name in the code');
  assert.ok(read('README.md').includes('fileserver') && read('docs/DEVELOPMENT.md').includes('fileserver'), 'generic example server name in the docs');
});

test('the browser PDF reader turns off eval for JavaScript in PDFs (CVE-2024-4367, Build 98)', () => {
  const app = read('js/app.js');
  const calls = [...app.matchAll(/getDocument\(\{([^}]*)\}\)/g)].map((m) => m[1]);
  assert.ok(calls.length >= 2, 'two browser getDocument calls');
  for (const c of calls) assert.ok(/isEvalSupported:\s*false/.test(c), 'getDocument sets isEvalSupported: false');
  assert.ok(/isEvalSupported:\s*false/.test(read('server/extract.js')), 'server PDF extract keeps isEvalSupported: false');
  const worker = read('index.html');
  assert.ok(worker.includes('./js/vendor/pdf.min.js?v=1'), 'PDF reader still loads the vendored pdf.js');
});
