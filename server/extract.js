/* FileCraft library — pull searchable text out of files.
   Plain text and code are read directly. Office, OpenDocument, EPUB, RTF, mail and
   HTML files use the bundled CraftWorks reader. PDF text uses the bundled PDF.js.
   Images and scanned PDFs with no text layer are left for the OCR step. */
'use strict';

const path = require('path');
const APP_ROOT = path.resolve(__dirname, '..');
const Identify = require(path.join(APP_ROOT, 'js/identify.js'));
const Types = require(path.join(APP_ROOT, 'js/types.js'));
const Craft = require(path.join(APP_ROOT, 'js/vendor/craftworks-import.js'));
const pdfjs = require(path.join(APP_ROOT, 'js/vendor/pdf.min.js'));
pdfjs.GlobalWorkerOptions.workerSrc = path.join(APP_ROOT, 'js/vendor/pdf.worker.min.js');

const DEFAULT_MAX_TEXT_CHARS = 1000000;
const DEFAULT_MAX_PDF_PAGES = 150;
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'tif', 'tiff', 'bmp', 'webp', 'gif']);
const DIRECT_TEXT_EXTS = new Set(('txt text log nfo readme md markdown rst adoc org tex bib csv tsv json jsonl ndjson geojson ipynb webmanifest ' +
  'xml svg yaml yml ini cfg conf toml env properties srt vtt ass ssa sub lrc m3u m3u8 pls sfv ics vcf eml mbox ' +
  'js mjs cjs jsx ts tsx kts css scss sass less py rb go rs c h cpp cc cxx hpp cs java kt swift php sh bash zsh fish bat cmd ps1 sql lua pl r dart vue svelte ' +
  'graphql gql diff patch asc pem crt key pub reg rtf fb2 cmake mk makefile dockerfile gradle gitignore editorconfig ' +
  'hs ex exs erl clj cljs scala groovy vb vbs fs fsx elm nim zig jl tcl awk coffee proto asm s ahk applescript au3 bas erb jsp for f77 ' +
  'jsonld desktop url ofx qif ris ppk fasta fastq sam mol cue xpt emlx warc vcard mab ccd idx opf inf p7b csr mds asx xspf osm').split(' '));
const HTML_EXTS = new Set(['html', 'htm', 'xhtml', 'mht', 'mhtml']);
const CRAFT_EXTS = new Set(Craft.formats.map((f) => f.ext));

function maxTextChars() {
  const n = Number(process.env.FILECRAFT_MAX_TEXT_CHARS);
  return Number.isFinite(n) && n >= 1000 ? Math.floor(n) : DEFAULT_MAX_TEXT_CHARS;
}
function maxPdfPages() {
  const n = Number(process.env.FILECRAFT_MAX_PDF_PAGES);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : DEFAULT_MAX_PDF_PAGES;
}

function cleanText(s) {
  return String(s == null ? '' : s)
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, ' ')
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
function limitText(s, notes) {
  const t = cleanText(s);
  const max = maxTextChars();
  if (t.length <= max) return t;
  if (notes) notes.push('Text stops at ' + max.toLocaleString('en-US') + ' characters.');
  return t.slice(0, max);
}

function decodeBytes(bytes) {
  let enc = 'utf-8';
  try {
    const ti = Identify.detectText(bytes);
    if (ti && ti.enc) enc = ti.enc;
  } catch (e) { /* use utf-8 */ }
  if (enc === 'utf-16be') {
    try { return new TextDecoder('utf-16be', { fatal: false }).decode(bytes); } catch (e) { /* fall through */ }
  }
  try { return new TextDecoder(enc === 'utf-8' ? 'utf-8' : enc, { fatal: false }).decode(bytes); } catch (e) {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

function flattenCells(cells) {
  if (!cells) return '';
  if (typeof cells === 'string') return cells;
  const keys = Object.keys(cells);
  if (!keys.length) return '';
  const rows = new Map();
  let simple = true;
  for (const key of keys) {
    const m = /^([A-Z]+)(\d+)$/.exec(key);
    if (!m) { simple = false; break; }
    const r = Number(m[2]);
    let c = 0;
    for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
    if (!rows.has(r)) rows.set(r, []);
    rows.get(r).push([c, String(cells[key])]);
  }
  if (!simple) return keys.map((k) => String(cells[k])).join('\n');
  return Array.from(rows.keys()).sort((a, b) => a - b).map((r) => {
    const cols = rows.get(r).sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const [c, v] of cols) { while (out.length < c - 1) out.push(''); out[c - 1] = v; }
    return out.join('\t').replace(/\t+$/, '');
  }).join('\n');
}

function flattenSlides(slides) {
  if (!Array.isArray(slides)) return '';
  return slides.map((s, i) => {
    const parts = [];
    if (s.title) parts.push(String(s.title));
    if (s.subtitle) parts.push(String(s.subtitle));
    if (s.body) parts.push(String(s.body));
    if (s.notes) parts.push('Notes: ' + s.notes);
    if (!parts.length && s.html) parts.push(String(s.html).replace(/<[^>]+>/g, ' '));
    return parts.length ? ('Slide ' + (i + 1) + '\n' + parts.join('\n')) : '';
  }).filter(Boolean).join('\n\n');
}

function asFile(name, bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const copy = Buffer.from(buf);
  return {
    name,
    arrayBuffer: async () => copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength),
    text: async () => decodeBytes(bytes),
  };
}

async function extractPdf(bytes, opts = {}) {
  const maxPages = opts.maxPages || maxPdfPages();
  let doc = null;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      verbosity: 0,
      disableFontFace: true,
      useSystemFonts: false,
      isEvalSupported: false,
    }).promise;
    const pages = Math.min(doc.numPages, maxPages);
    const out = [];
    for (let i = 1; i <= pages; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      let s = '';
      for (const item of tc.items || []) {
        if (item.str) {
          s += item.str;
          s += item.hasEOL ? '\n' : ' ';
        } else if (item.hasEOL) {
          s += '\n';
        }
      }
      const t = cleanText(s);
      if (t) out.push(t);
    }
    return {
      text: limitText(out.join('\n\n')),
      pageCount: doc.numPages,
      pagesRead: pages,
      truncatedPages: doc.numPages > pages,
    };
  } finally {
    if (doc) { try { await doc.destroy(); } catch (e) { /* ignore */ } }
  }
}

/* Classify a file. Use bytes when they are present; otherwise fall back to the name. */
function classifyFile(name, bytes) {
  const ext = Identify.canonExt(Identify.extOf(name));
  if (bytes && bytes.length) {
    try {
      const v = Identify.identify(bytes, name);
      return { ext: Identify.canonExt(v.ext) || ext, kind: v.kind || 'other', mime: v.mime || 'application/octet-stream' };
    } catch (e) { /* fall back to the name */ }
  }
  const t = Types.byExt[ext];
  return { ext, kind: t ? t.kind : 'other', mime: t ? t.mime : 'application/octet-stream' };
}

/* Returns { text, source, state, note }. source: none | text | document | pdf
   state: none | ok | empty | skipped | error */
async function extractText({ bytes, name, ext }) {
  const extIn = String(ext || Identify.extOf(name) || '').toLowerCase();
  const ce = Identify.canonExt(extIn);
  const notes = [];

  if (IMAGE_EXTS.has(extIn) || IMAGE_EXTS.has(ce)) {
    return { text: '', source: 'none', state: 'none', note: 'OCR can read text from this image.' };
  }

  if (!bytes || !bytes.length) return { text: '', source: 'none', state: 'empty', note: 'The file is empty.' };

  try {
    if (ce === 'pdf') {
      const r = await extractPdf(bytes);
      if (r.truncatedPages) notes.push('Read the first ' + r.pagesRead + ' of ' + r.pageCount + ' pages.');
      const text = limitText(r.text, notes);
      if (!text) return { text: '', source: 'pdf', state: 'empty', note: 'No text layer in this PDF. OCR can read the pages when pdftoppm is installed.' };
      return { text, source: 'pdf', state: 'ok', note: notes.join(' ') };
    }

    if (HTML_EXTS.has(extIn) || HTML_EXTS.has(ce)) {
      const raw = decodeBytes(bytes);
      let text = '';
      try {
        const r = await Craft.read(asFile(name, bytes));
        if (r && r.text) text = r.text;
      } catch (e) { /* fall back to a simple tag strip */ }
      if (!text) text = raw.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
      text = limitText(text, notes);
      return { text, source: 'document', state: text ? 'ok' : 'empty', note: notes.join(' ') || (text ? '' : 'No readable text in this page.') };
    }

    if (DIRECT_TEXT_EXTS.has(extIn) || DIRECT_TEXT_EXTS.has(ce)) {
      const text = limitText(decodeBytes(bytes), notes);
      return { text, source: 'text', state: text ? 'ok' : 'empty', note: notes.join(' ') };
    }

    if (CRAFT_EXTS.has(extIn) || CRAFT_EXTS.has(ce)) {
      const r = await Craft.read(asFile(name, bytes));
      if (r) {
        let text = r.text || '';
        const cells = flattenCells(r.cells);
        const slides = flattenSlides(r.slides);
        if (!cleanText(text)) {
          text = [slides, cells].filter(Boolean).join('\n\n');
        } else if (slides) {
          text += '\n\n' + slides;
        } else if (cells) {
          text += '\n\n' + cells;
        }
        text = limitText(text, notes);
        if (text) return { text, source: 'document', state: 'ok', note: notes.join(' ') };
        return { text: '', source: 'document', state: 'empty', note: (r.warnings && r.warnings[0]) || 'The document has no readable text.' };
      }
    }
  } catch (e) {
    return { text: '', source: ce === 'pdf' ? 'pdf' : 'document', state: 'error', note: e.message || String(e) };
  }

  return { text: '', source: 'none', state: 'none', note: '' };
}

module.exports = {
  extractText, extractPdf, classifyFile, cleanText, limitText, decodeBytes,
  IMAGE_EXTS, DIRECT_TEXT_EXTS, CRAFT_EXTS, HTML_EXTS,
};
