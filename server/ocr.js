/* FileCraft library — OCR for pictures and pages with no text layer.
   Engines, in order: the tesseract command, then the optional tesseract.js package.
   PDF OCR also needs pdftoppm (Poppler) to turn pages into pictures. */
'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');
const { createRequire } = require('module');

function commandWorks(cmd, args) {
  try {
    const r = spawnSync(cmd, args, { stdio: 'ignore', timeout: 5000, windowsHide: true });
    return !r.error && r.status === 0;
  } catch (e) { return false; }
}

function runCommand(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [], err = [];
    let size = 0;
    const cap = opts.maxBuffer || 24 * 1024 * 1024;
    const timer = setTimeout(() => { try { child.kill(); } catch (e) { /* ignore */ } reject(new Error(cmd + ' took too long.')); }, opts.timeout || 180000);
    child.stdout.on('data', (d) => { size += d.length; if (size <= cap) out.push(d); });
    child.stderr.on('data', (d) => { if (err.length < 60) err.push(d); });
    child.on('error', (e) => { clearTimeout(timer); reject(new Error('Could not start ' + cmd + ': ' + e.message)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out).toString('utf8'));
      else reject(new Error((Buffer.concat(err).toString('utf8').trim().split(/\r?\n/).pop() || (cmd + ' stopped with code ' + code))));
    });
  });
}

function resolveTesseractJs(appRoot) {
  if (process.env.FILECRAFT_OCR_JS === '0') return null;
  try {
    const req = createRequire(path.join(appRoot, 'package.json'));
    return req.resolve('tesseract.js');
  } catch (e) { return null; }
}

async function createOcrEngine(opts = {}) {
  const appRoot = opts.appRoot || path.resolve(__dirname, '..');
  const dataDir = opts.dataDir || appRoot;
  const lang = String(opts.lang || process.env.FILECRAFT_OCR_LANG || 'eng').trim() || 'eng';
  const off = String(process.env.FILECRAFT_OCR || '').toLowerCase() === 'off';
  const cli = !off && commandWorks('tesseract', ['--version']);
  const jsPath = off ? null : resolveTesseractJs(appRoot);
  const rasterizer = commandWorks('pdftoppm', ['-v']);
  let workerPromise = null;
  let worker = null;

  async function getWorker() {
    if (worker) return worker;
    if (!jsPath) throw new Error('The tesseract.js package is not installed.');
    if (!workerPromise) {
      workerPromise = (async () => {
        const cachePath = path.join(dataDir, 'ocr-cache');
        await fsp.mkdir(cachePath, { recursive: true });
        const mod = require(jsPath);
        const createWorker = mod.createWorker || (mod.default && mod.default.createWorker);
        if (!createWorker) throw new Error('The installed tesseract.js package has no createWorker.');
        const w = await createWorker(lang, 1, { cachePath });
        worker = w;
        return w;
      })().catch((e) => { workerPromise = null; throw e; });
    }
    return workerPromise;
  }

  async function dropWorker() {
    const w = worker;
    worker = null; workerPromise = null;
    if (w) { try { await w.terminate(); } catch (e) { /* ignore */ } }
  }

  const status = () => ({
    available: Boolean(cli || jsPath),
    engine: cli ? 'tesseract' : (jsPath ? 'tesseract.js' : null),
    cli,
    js: Boolean(jsPath),
    languages: [lang],
    lang,
    pdf: Boolean((cli || jsPath) && rasterizer),
    rasterizer,
  });

  async function recognizeJs(filePath) {
    let w = await getWorker();
    try {
      const res = await w.recognize(filePath);
      return res && res.data ? String(res.data.text || '') : '';
    } catch (e) {
      await dropWorker();
      w = await getWorker();
      const res = await w.recognize(filePath);
      return res && res.data ? String(res.data.text || '') : '';
    }
  }

  async function recognizeImage(filePath) {
    if (off) throw new Error('OCR is turned off.');
    if (cli) {
      const out = await runCommand('tesseract', [filePath, 'stdout', '-l', lang], { timeout: 180000 });
      return cleanOcr(out);
    }
    if (jsPath) return cleanOcr(await recognizeJs(filePath));
    throw new Error('No OCR engine is available. Install Tesseract, or run npm install to add the optional tesseract.js package.');
  }

  async function recognizePdf(filePath, maxPages = 25) {
    const st = status();
    if (!st.available) throw new Error('No OCR engine is available.');
    if (!rasterizer) return { skipped: true, reason: 'PDF OCR needs pdftoppm (Poppler). Install Poppler, or use a PDF with a text layer.' };
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'filecraft-ocr-'));
    try {
      await runCommand('pdftoppm', ['-r', '200', '-png', '-f', '1', '-l', String(maxPages), filePath, path.join(tmp, 'page')], { timeout: 240000 });
      const names = (await fsp.readdir(tmp)).filter((n) => /\.png$/i.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      if (!names.length) return { skipped: true, reason: 'Could not turn the PDF pages into pictures.' };
      const out = [];
      for (let i = 0; i < names.length; i++) {
        const t = await recognizeImage(path.join(tmp, names[i]));
        if (t) out.push('[Page ' + (i + 1) + ']\n' + t);
      }
      return { text: out.join('\n\n'), pages: names.length };
    } finally {
      try { await fsp.rm(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  }

  return {
    status,
    recognizeImage,
    recognizePdf,
    close: dropWorker,
  };
}

function cleanOcr(s) {
  return String(s == null ? '' : s)
    .replace(/\f/g, '\n')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

module.exports = { createOcrEngine, cleanOcr };
