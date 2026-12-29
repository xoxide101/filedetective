'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../js/identify.js');

const B = (...parts) => {
  const arrs = parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p)));
  return new Uint8Array(Buffer.concat(arrs));
};
const pad = (b, n) => { const out = new Uint8Array(n); out.set(b); return out; };
const u32le = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];

test('canonical extension and aliases', () => {
  assert.equal(I.canonExt('.JPEG'), 'jpg');
  assert.equal(I.canonExt('tiff'), 'tif');
  assert.equal(I.canonExt('htm'), 'html');
  assert.equal(I.extOf('photo.JPG'), 'jpg');
  assert.equal(I.extOf('noext'), '');
});

test('magic signatures at byte 0', () => {
  const cases = [
    [B('\x89PNG\r\n\x1a\n', new Array(30).fill(0)), 'png', 'image', 'image/png'],
    [B([0xFF, 0xD8, 0xFF, 0xE0], new Array(30).fill(0)), 'jpg', 'image', 'image/jpeg'],
    [B('GIF89a', new Array(30).fill(0)), 'gif', 'image', 'image/gif'],
    [B('%PDF-1.7\n', new Array(30).fill(0x20)), 'pdf', 'document', 'application/pdf'],
    [B('{\\rtf1\\ansi hello}'), 'rtf', 'document', /rtf/],
    [B('SQLite format 3\x00', new Array(30).fill(0)), 'sqlite', 'data', 'application/vnd.sqlite3'],
    [B('fLaC', new Array(30).fill(0)), 'flac', 'audio', 'audio/flac'],
    [B('\x1f\x8b\x08', new Array(30).fill(0)), 'gz', 'archive', 'application/gzip'],
    [B('7z\xbc\xaf\x27\x1c', new Array(30).fill(0)), '7z', 'archive', /7z/],
    [B('Rar!\x1a\x07\x00', new Array(30).fill(0)), 'rar', 'archive', /rar/],
    [B('OTTO', new Array(30).fill(0)), 'otf', 'font', 'font/otf'],
    [B('wOF2', new Array(30).fill(0)), 'woff2', 'font', 'font/woff2'],
    [B('PAR1', new Array(30).fill(0)), 'parquet', 'data', /parquet/],
    [B('\x00asm', [1, 0, 0, 0], new Array(20).fill(0)), 'wasm', 'executable', 'application/wasm'],
  ];
  for (const [bytes, ext, kind, mime] of cases) {
    const v = I.identify(bytes, 'file.bin');
    assert.equal(v.ext, ext, 'ext for ' + JSON.stringify(v.family));
    assert.equal(v.kind, kind);
    if (mime instanceof RegExp) assert.match(v.mime, mime); else assert.equal(v.mime, mime);
    assert.equal(v.confidence, 'certain');
  }
  // A bare MZ header with no PE part is a DOS program: likely, not certain
  const dos = I.identify(B('MZ', [0, 0], new Array(200).fill(0)), 'file.bin');
  assert.equal(dos.ext, 'exe');
  assert.equal(dos.confidence, 'likely');
});

test('RIFF containers: WebP, WAV, AVI and Ogg subtypes', () => {
  const riff = (kind) => B('RIFF', [20, 0, 0, 0], kind, new Array(20).fill(0));
  assert.equal(I.identify(riff('WEBP'), 'a.bin').ext, 'webp');
  assert.equal(I.identify(riff('WAVE'), 'a.bin').ext, 'wav');
  assert.equal(I.identify(riff('AVI '), 'a.bin').ext, 'avi');
  assert.equal(I.identify(B('OggS', new Array(20).fill(0), 'OpusHead'), 'a.bin').ext, 'opus');
  assert.equal(I.identify(B('OggS', new Array(20).fill(0)), 'a.bin').ext, 'ogg');
  assert.equal(I.identify(B('OggS', new Array(20).fill(0), 'theora'), 'a.bin').ext, 'ogv');
});

test('ftyp brands: mp4, mov, m4a, heic, avif, 3gp', () => {
  const ftyp = (brand) => B([0, 0, 0, 0x18], 'ftyp', brand, new Array(16).fill(0));
  assert.equal(I.identify(ftyp('isom'), 'a').ext, 'mp4');
  assert.equal(I.identify(ftyp('qt  '), 'a').ext, 'mov');
  assert.equal(I.identify(ftyp('M4A '), 'a').kind, 'audio');
  assert.equal(I.identify(ftyp('M4A '), 'a').ext, 'm4a');
  assert.equal(I.identify(ftyp('heic'), 'a').ext, 'heic');
  assert.equal(I.identify(ftyp('avif'), 'a').ext, 'avif');
  assert.equal(I.identify(ftyp('3gp4'), 'a').ext, '3gp');
});

test('PE, ELF, Mach-O, Java class, WASM facts', () => {
  const pe = pad(B('MZ', new Array(58).fill(0), u32le(64), 'PE\x00\x00', [0x64, 0x86], [0, 0], new Array(16).fill(0), [0, 0], [0x22, 0x20]), 300);
  const v = I.identify(pe, 'app.exe');
  assert.equal(v.ext, 'exe');
  assert.equal(v.sub.machine, 'x86-64');
  assert.equal(v.nameMatches, true);

  const elf = pad(B('\x7fELF', [2, 1, 1, 0], new Array(8).fill(0), [2, 0], [0x3e, 0], new Array(8).fill(0)), 64);
  const ve = I.identify(elf, 'prog');
  assert.equal(ve.ext, 'elf');
  assert.equal(ve.sub.bits, 64);
  assert.equal(ve.sub.machine, 'x86-64');

  const macho = pad(B([0xcf, 0xfa, 0xed, 0xfe], [0x07, 0, 0, 1], new Array(24).fill(0)), 64);
  const vm = I.identify(macho, 'mac');
  assert.equal(vm.family, 'macOS program (Mach-O)');
  assert.equal(vm.sub.machine, 'x86-64');

  const java = pad(B([0xca, 0xfe, 0xba, 0xbe], [0, 0, 0, 52], new Array(30).fill(0)), 60);
  const vj = I.identify(java, 'Main.class');
  assert.equal(vj.ext, 'class');
  assert.equal(vj.sub.major, 52);

  const wasm = pad(B('\x00asm', [1, 0, 0, 0], new Array(20).fill(0)), 40);
  assert.equal(I.identify(wasm, 'x.wasm').sub, null);
  assert.equal(I.identify(wasm, 'x.wasm').kind, 'executable');
});

test('ZIP family from entry names', () => {
  const zip = B('PK\x03\x04', new Array(40).fill(0));
  const z = (names, name) => I.identify(zip, name || 'file', { zipNames: names });
  assert.equal(z(['word/document.xml', '[Content_Types].xml'], 'x.docx').ext, 'docx');
  assert.equal(z(['word/document.xml'], 'x.docx').kind, 'document');
  assert.equal(z(['xl/workbook.xml']).ext, 'xlsx');
  assert.equal(z(['ppt/presentation.xml']).ext, 'pptx');
  assert.equal(z(['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/ch1.xhtml']).ext, 'epub');
  assert.equal(z(['content.xml', 'META-INF/manifest.xml'], 'notes.odt').ext, 'odt');
  assert.equal(z(['content.xml', 'META-INF/manifest.xml'], 'sheet.ods').kind, 'sheet');
  assert.equal(z(['AndroidManifest.xml', 'classes.dex']).ext, 'apk');
  assert.equal(z(['META-INF/MANIFEST.MF', 'a/B.class']).ext, 'jar');
  assert.equal(z(['p1.png', 'p2.png', 'p3.png'], 'book.cbz').ext, 'cbz');
  assert.equal(z(['readme.txt']).ext, 'zip');
  assert.equal(z(['readme.txt'], 'a.zip').nameMatches, true);
  assert.equal(z(['word/document.xml'], 'a.docx').nameMatches, true);
});

test('OLE compound file subtypes', () => {
  const ole = (names) => {
    const parts = [Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]), Buffer.alloc(512)];
    for (const n of names) parts.push(Buffer.from(n.split('').join('\x00') + '\x00\x00', 'latin1'));
    return new Uint8Array(Buffer.concat(parts));
  };
  assert.equal(I.identify(ole(['WordDocument']), 'a.bin').ext, 'doc');
  assert.equal(I.identify(ole(['Workbook']), 'a.bin').ext, 'xls');
  assert.equal(I.identify(ole(['PowerPoint Document']), 'a.bin').ext, 'ppt');
  assert.equal(I.identify(ole(['__substg1.0_0037001F']), 'a.bin').kind, 'mail');
  assert.equal(I.identify(ole(['EncryptedPackage']), 'a.docx').family, 'Password-locked Office file');
  assert.equal(I.identify(ole([]), 'a.bin').ext, 'ole');
});

test('MP3, bzip2, tar, iso and tail markers', () => {
  assert.equal(I.identify(pad(B('ID3\x03\x00\x00\x00', new Array(30).fill(0)), 46), 'song').ext, 'mp3');
  assert.equal(I.identify(pad(B([0xFF, 0xFB, 0x90, 0x00], new Array(40).fill(0)), 48), 'song').ext, 'mp3');
  assert.equal(I.identify(pad(B('BZh9', new Array(30).fill(0)), 40), 'a').ext, 'bz2');
  const tar = pad(B(new Array(257).fill(0), 'ustar', new Array(300).fill(0)), 600);
  assert.equal(I.identify(tar, 'a.tar').ext, 'tar');
  const iso = pad(B(new Array(0x8001).fill(0), 'CD001'), 0x8100);
  assert.equal(I.identify(iso, 'a.iso').ext, 'iso');
  const vhd = B(new Array(5000).fill(0), 'conectix', new Array(504).fill(0));
  assert.equal(I.identify(vhd, 'a.bin').ext, 'vhd');
  const dmg = B(new Array(5000).fill(0), 'koly', new Array(508).fill(0));
  assert.equal(I.identify(dmg, 'a.bin').ext, 'dmg');
});

test('text: JSON, HTML, SVG, CSV, XML, email, plain text and encodings', () => {
  const names = (b, n) => { const v = I.identify(B(b), n); return v; };

  const json = names('{"name":"FileCraft","ok":true}', 'data.bin');
  assert.equal(json.ext, 'json');
  assert.equal(json.family, 'JSON data');
  assert.equal(json.nameMatches, null);
  assert.equal(json.mismatch, false);

  const badJson = names('{not json at all}', 'data.json');
  assert.equal(badJson.ext, 'json');
  assert.equal(badJson.confidence, 'likely');

  const html = names('<!DOCTYPE html><html><body><h1>Hi</h1></body></html>', 'page.txt');
  assert.equal(html.ext, 'html');
  assert.equal(html.mismatch, false); // .txt is still a text name
  const htmlWrong = names('<!DOCTYPE html><html><body><h1>Hi</h1></body></html>', 'page.jpg');
  assert.equal(htmlWrong.mismatch, true);

  const svg = names('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>', 'pic.dat');
  assert.equal(svg.ext, 'svg');
  assert.equal(svg.kind, 'image');

  const csv = names('name,age,city\nAda,36,London\nGrace,45,New York\n', 'people.csv');
  assert.equal(csv.ext, 'csv');
  assert.equal(csv.nameMatches, true);
  assert.equal(csv.kind, 'text');

  const csvUnnamed = names('name,age,city\nAda,36,London\nGrace,45,New York\n', 'people.txt');
  assert.equal(csvUnnamed.ext, 'csv');
  assert.ok(['content', 'extension'].includes(csvUnnamed.via));

  const tsv = names('a\tb\tc\n1\t2\t3\n', 'data.tsv');
  assert.equal(tsv.ext, 'tsv');

  const prose = names('This is a normal paragraph. It has commas, but not the same number.\nAnother line here.\n', 'notes.txt');
  assert.equal(prose.ext, 'txt');

  const xml = names('<?xml version="1.0"?><root><item>1</item></root>', 'data.xml');
  assert.equal(xml.ext, 'xml');

  const eml = names('From: Ada <ada@example.com>\nTo: Bob <bob@example.com>\nSubject: Hello\n\nHi Bob.\n', 'mail.bin');
  assert.equal(eml.ext, 'eml');
  assert.equal(eml.kind, 'mail');

  const sh = names('#!/bin/bash\necho hi\n', 'run');
  assert.equal(sh.kind, 'code');
  assert.equal(sh.ext, 'sh');

  const ics = names('BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR\n', 'x.ics');
  assert.equal(ics.ext, 'ics');

  // UTF-16LE with BOM
  const text = 'Hello UTF-16\n';
  const u16 = new Uint8Array(2 + text.length * 2);
  u16[0] = 0xFF; u16[1] = 0xFE;
  for (let i = 0; i < text.length; i++) u16[2 + i * 2] = text.charCodeAt(i);
  const v16 = I.identify(u16, 'win.txt');
  assert.equal(v16.ext, 'txt');
  assert.equal(v16.text, 'utf-16le');

  // Windows-1252 text (not valid UTF-8)
  const cp = new Uint8Array([0x63, 0x61, 0x66, 0xE9, 0x20, 0x6D, 0x65, 0x6E, 0x75, 0x0A]); // "café menu"
  const vcp = I.identify(cp, 'menu.txt');
  assert.equal(vcp.text, 'windows-1252');
  assert.equal(vcp.ext, 'txt');

  // text name but binary bytes
  const vb = I.identify(new Uint8Array([0, 1, 2, 3, 0, 255, 0]), 'notes.txt');
  assert.equal(vb.kind, 'other');
  assert.equal(vb.mismatch, true);
});

test('unknown binary and extension-only guesses', () => {
  const unk = I.identify(new Uint8Array([0, 1, 2, 3, 250, 251, 0, 0, 77, 0]), 'mystery.xyz');
  assert.equal(unk.kind, 'other');
  assert.equal(unk.ext, '');
  assert.equal(unk.mismatch, false);

  const tga = I.identify(new Uint8Array([0, 1, 2, 3, 250, 251, 0, 0, 77, 0]), 'pic.tga');
  assert.equal(tga.ext, 'tga');
  assert.equal(tga.confidence, 'guess');
  assert.equal(tga.nameMatches, true);
});

test('name mismatch and name checks', () => {
  const png = B('\x89PNG\r\n\x1a\n', new Array(30).fill(0));
  const v = I.identify(png, 'photo.jpg');
  assert.equal(v.mismatch, true);
  assert.equal(v.nameMatches, false);
  assert.equal(v.nameExt, 'jpg');
  const v2 = I.identify(png, 'photo.png');
  assert.equal(v2.mismatch, false);
  const v3 = I.identify(png, 'photo');
  assert.equal(v3.nameMatches, null);
  // a PDF named .txt disagrees with the name (.txt is a text type)
  const pdfTxt = I.identify(B('%PDF-1.4\n', new Array(30).fill(0x20)), 'notes.txt');
  assert.equal(pdfTxt.mismatch, true);
  assert.equal(pdfTxt.nameMatches, false);
  const empty = I.identify(new Uint8Array(0), 'zero.bin');
  assert.equal(empty.family, 'Empty file');
  assert.equal(empty.kind, 'other');
});

test('wrong-name check works for every known format', () => {
  const T = require('../js/types.js');
  const png = B('\x89PNG\r\n\x1a\n', new Array(30).fill(0));
  const generic = new Set(['bin', 'dat', 'raw', 'tmp', 'temp', 'dmp', 'dump', 'img', 'ole', 'riff', 'iff', 'out', 'bak', 'file', 'part', 'crdownload', 'download']);
  let flagged = 0;
  for (const t of T.types) {
    const v = I.identify(png, 'mystery.' + t.ext);
    if (t.ext === 'png' || t.ext === 'apng') { assert.equal(v.mismatch, false, t.ext); continue; }
    if (generic.has(t.ext)) { assert.equal(v.nameMatches, null, t.ext); continue; }
    assert.equal(v.mismatch, true, 'a PNG named .' + t.ext + ' must be flagged');
    flagged++;
  }
  assert.ok(flagged > 600);
  // text formats that prove another type
  const html = '<!DOCTYPE html><html><body><h1>Hi</h1></body></html>';
  assert.equal(I.identify(B(html), 'page.json').mismatch, true);
  assert.equal(I.identify(B('{"a":1}'), 'page.html').mismatch, true);
  assert.equal(I.identify(B('a,b\n1,2\n'), 'page.html').mismatch, true);
  assert.equal(I.identify(B('just words with no markup at all\n'), 'page.html').mismatch, true);
  assert.equal(I.identify(B(html), 'page.md').mismatch, false);
  // XML formats accept the .xml name
  assert.equal(I.identify(B('<rss version="2.0"><channel><title>x</title></channel></rss>'), 'feed.xml').mismatch, false);
  assert.equal(I.identify(B('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>'), 'pic.xml').mismatch, false);
  // a shell script keeps its shell name with a shebang
  for (const ext of ['sh', 'bash', 'zsh', 'fish']) {
    const v = I.identify(B('#!/bin/bash\necho hi\n'), 'run.' + ext);
    assert.equal(v.mismatch, false, ext);
    assert.equal(v.ext, ext);
  }
  // a catalog alias name fits the type it is another name for
  assert.equal(I.identify(B('-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n'), 'key.asc').mismatch, false);
});

test('quickZipNames reads local headers of a stored zip', () => {
  // build a tiny stored zip by hand
  const crc = require('../js/hash.js').crc32(Buffer.from('hi'));
  const name = Buffer.from('word/document.xml');
  const data = Buffer.from('hi');
  const local = Buffer.alloc(30 + name.length);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 8); local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
  name.copy(local, 30);
  const bytes = new Uint8Array(Buffer.concat([local, data]));
  const names = I.quickZipNames(bytes);
  assert.deepEqual(names, ['word/document.xml']);
  const v = I.identify(bytes, 'mystery.bin');
  assert.equal(v.ext, 'docx');
});


test('Build 3: more byte signatures (images, fonts, programs, data)', () => {
  const Z = (n) => new Array(n).fill(0);
  const PE = (dll, sub) => {
    const b = Buffer.alloc(300);
    b.write('MZ', 0, 'latin1'); b.writeUInt32LE(64, 0x3C); b.write('PE\0\0', 64, 'latin1');
    b.writeUInt16LE(0x8664, 68); b.writeUInt16LE(dll ? 0x2022 : 0x22, 64 + 22); b.writeUInt16LE(sub, 64 + 24 + 68);
    return new Uint8Array(b);
  };
  const ELF = (type, appimage) => {
    const b = Buffer.alloc(80);
    b.write('\x7fELF', 0, 'latin1'); b[4] = 2; b[5] = 1;
    if (appimage) b.write('AI\x02', 8, 'latin1');
    b.writeUInt16LE(type, 16); b.writeUInt16LE(0x3E, 18);
    return new Uint8Array(b);
  };
  const tiffRaw = (make, dng) => {
    const n = (make ? 1 : 0) + (dng ? 1 : 0);
    const dataOff = 8 + 2 + 12 * n + 4;
    const b = Buffer.alloc(dataOff + (make ? make.length : 0) + 8);
    b.write('II*\0', 0, 'latin1'); b.writeUInt32LE(8, 4); b.writeUInt16LE(n, 8);
    let e = 10;
    if (make) { b.writeUInt16LE(0x010F, e); b.writeUInt16LE(2, e + 2); b.writeUInt32LE(make.length, e + 4); b.writeUInt32LE(dataOff, e + 8); b.write(make, dataOff, 'latin1'); e += 12; }
    if (dng) { b.writeUInt16LE(0xC612, e); b.writeUInt16LE(1, e + 2); b.writeUInt32LE(4, e + 4); b.writeUInt32LE(0x00000401, e + 8); }
    return new Uint8Array(b);
  };
  const ole = (names) => {
    const parts = [Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]), Buffer.alloc(512)];
    for (const n of names) parts.push(Buffer.from(n.split('').join('\x00') + '\x00\x00', 'latin1'));
    return new Uint8Array(Buffer.concat(parts));
  };
  // TGA 2.0 footer, PSB, JNG, CRW
  assert.equal(I.identify(B(Z(60), 'TRUEVISION-XFILE.\x00'), 'x.tga').confidence, 'certain');
  assert.equal(I.identify(B('8BPS', [0, 0, 0, 2], Z(40)), 'x.psb').ext, 'psb');
  assert.equal(I.identify(B('8BPS', [0, 0, 0, 1], Z(40)), 'x.psd').ext, 'psd');
  assert.equal(I.identify(B([0x8B, 0x4A, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], Z(40)), 'a.jng').ext, 'jng');
  assert.equal(I.identify(B('II\x1A\x00\x00\x00HEAPCCDR', Z(40)), 'a.crw').ext, 'crw');
  // TIFF based RAW formats
  assert.equal(I.identify(tiffRaw('NIKON CORPORATION'), 'a.nef').ext, 'nef');
  assert.equal(I.identify(tiffRaw('SONY'), 'a.arw').ext, 'arw');
  assert.equal(I.identify(tiffRaw('PENTAX Corporation'), 'a.pef').ext, 'pef');
  assert.equal(I.identify(tiffRaw('Hasselblad'), 'a.3fr').ext, '3fr');
  assert.equal(I.identify(tiffRaw('', true), 'a.dng').ext, 'dng');
  assert.equal(I.identify(B('II*\x00', u32le(8), Z(40)), 'a.tif').ext, 'tif');
  // PE subtypes
  assert.equal(I.identify(PE(false, 10), 'bootx64.efi').ext, 'efi');
  assert.equal(I.identify(PE(false, 3), 'a.scr').ext, 'scr');
  assert.equal(I.identify(PE(true, 3), 'a.ocx').ext, 'ocx');
  assert.equal(I.identify(PE(true, 3), 'a.drv').ext, 'drv');
  assert.equal(I.identify(PE(true, 3), 'a.sys').ext, 'sys');
  assert.equal(I.identify(PE(true, 3), 'a.dll').ext, 'dll');
  assert.equal(I.identify(B('MZ', Z(60)), 'a.fon').ext, 'fon');
  // ELF subtypes
  assert.equal(I.identify(ELF(2, true), 'App.AppImage').ext, 'appimage');
  assert.equal(I.identify(ELF(1), 'x.ko').ext, 'ko');
  assert.equal(I.identify(ELF(1), 'x.o').ext, 'o');
  assert.equal(I.identify(ELF(3), 'x.so').ext, 'so');
  // OLE subtypes
  assert.equal(I.identify(ole(['_StringPool', '_Tables']), 'setup.msi').ext, 'msi');
  assert.equal(I.identify(ole(['HWP Document File']), 'a.hwp').ext, 'hwp');
  // Fonts and bytecode
  assert.equal(I.identify(B(Z(8), u32le(0x00020001), Z(22), 'LP', Z(20)), 'a.eot').ext, 'eot');
  assert.equal(I.identify(B([0x80, 0x01], u32le(12), '%!PS-AdobeFont', Z(10)), 'a.pfb').ext, 'pfb');
  assert.equal(I.identify(B('%!PS-AdobeFont-1.0: Test 001.000\n', Z(20)), 'a.pfa').ext, 'pfa');
  assert.equal(I.identify(B('%!PS-Adobe-3.0\n%%Pages: 1\n%%EOF\n'), 'a.ps').ext, 'ps');
  assert.equal(I.identify(B([0x55, 0x0D, 0x0D, 0x0A], Z(20)), 'a.pyc').ext, 'pyc');
  assert.equal(I.identify(B([0x0A, 0x0D, 0x0D, 0x0A], Z(40)), 'a.pcapng').ext, 'pcapng');
  // Data and disks
  assert.equal(I.identify(B(Z(0x14), 'Standard Jet DB', Z(30)), 'a.mdb').ext, 'mdb');
  assert.equal(I.identify(B(Z(0x14), 'Standard ACE DB', Z(30)), 'a.accdb').ext, 'accdb');
  assert.equal(I.identify(B([1, 0x0F, 0, 0, 0, 0], Z(510)), 'db.mdf').ext, 'mdf');
  assert.equal(I.identify(B([1, 0x0F, 0, 0, 0, 0], Z(510)), 'db.ldf').ext, 'ldf');
  assert.equal(I.identify(B([0x30, 0x82, 0x00, 0x20], Z(32)), 'cert.der').ext, 'der');
  assert.equal(I.identify(B([0x30, 0x82, 0x00, 0x20], Z(32)), 'cert.crt').ext, 'crt');
  assert.equal(I.identify(B('MATLAB 5.0 MAT-file', Z(20)), 'a.mat').ext, 'mat');
  assert.equal(I.identify(B('AC1027', Z(40)), 'plan.dwg').ext, 'dwg');
  assert.equal(I.identify(B([0x03, 0xD9, 0xA2, 0x9A, 0x67, 0xFB, 0x4B, 0xB5], Z(40)), 'a.kdbx').ext, 'kdbx');
  assert.equal(I.identify(B(Z(5000), 'NER5', Z(8)), 'a.nrg').ext, 'nrg');
  assert.equal(I.identify(B('EVF\x09\x0D\x0A\xFF\x00', Z(40)), 'a.e01').ext, 'e01');
});

test('Build 3: more text formats and ZIP packages', () => {
  const z = (names, name) => I.identify(B('PK\x03\x04', new Array(40).fill(0)), name, { zipNames: names });
  assert.equal(z(['mimetype', 'maindoc.xml', 'layers/layer1', 'mergedimage.png'], 'paint.kra').ext, 'kra');
  assert.equal(z(['mimetype', 'stack.xml', 'data/layer0.png'], 'art.ora').ext, 'ora');
  assert.equal(z(['[Content_Types].xml', '3D/3dmodel.model'], 'part.3mf').ext, '3mf');
  assert.equal(z(['model.usdc'], 'toy.usdz').ext, 'usdz');
  assert.equal(z(['install.rdf'], 'addon.xpi').ext, 'xpi');
  assert.equal(z(['Payload/Demo.app/Info.plist'], 'demo.ipa').ext, 'ipa');
  assert.equal(z(['AppxManifest.xml'], 'app.appx').ext, 'appx');
  assert.equal(z(['AppxManifest.xml'], 'app.msix').ext, 'msix');
  assert.equal(z(['_rels/.rels', 'Package.nuspec'], 'pkg.nupkg').ext, 'nupkg');
  assert.equal(z(['extension.vsixmanifest'], 'ext.vsix').ext, 'vsix');
  assert.equal(z(['pkg-1.0.dist-info/WHEEL'], 'pkg.whl').ext, 'whl');
  assert.equal(z(['EGG-INFO/PKG-INFO'], 'pkg.egg').ext, 'egg');
  assert.equal(z(['AndroidManifest.xml', 'classes.jar'], 'lib.aar').ext, 'aar');
  assert.equal(z(['AndroidManifest.xml', 'classes.dex'], 'app.apk').ext, 'apk');
  const txt = (s2, name) => I.identify(B(s2), name);
  assert.equal(txt('<?xml version="1.0"?><rss version="2.0"><channel><title>T</title></channel></rss>', 'feed.rss').ext, 'rss');
  assert.equal(txt('<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>T</title></feed>', 'feed.atom').ext, 'atom');
  assert.equal(txt('<?xml version="1.0"?><note><to>Ada</to></note>', 'note.xml').ext, 'xml');
  assert.equal(txt('<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document/></kml>', 'map.kml').ext, 'kml');
  assert.equal(txt('<?xml version="1.0"?><office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:mimetype="application/vnd.oasis.opendocument.text"><office:body><office:text/></office:body></office:document>', 'doc.fodt').ext, 'fodt');
  assert.equal(txt('{"asset":{"version":"2.0"},"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],"meshes":[{"primitives":[]}]}', 'scene.gltf').ext, 'gltf');
  assert.equal(txt('{"name":"FileCraft","ok":true}', 'a.json').ext, 'json');
  assert.equal(txt('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n', 'tri.obj').ext, 'obj');
  assert.equal(txt('solid cube\nfacet normal 0 0 1\nendsolid cube\n', 'cube.stl').ext, 'stl');
  assert.equal(txt('ply\nformat ascii 1.0\nelement vertex 3\nend_header\n', 'mesh.ply').ext, 'ply');
  assert.equal(txt('0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n', 'plan.dxf').ext, 'dxf');
  assert.equal(txt('#VRML V2.0 utf8\nShape { geometry Box {} }\n', 'world.wrl').ext, 'wrl');
  assert.equal(txt('dn: cn=Ada,dc=example,dc=com\nobjectClass: person\ncn: Ada\n', 'dir.ldif').ext, 'ldif');
  assert.equal(txt('MIME-Version: 1.0\nContent-Type: multipart/related; boundary="b"\nContent-Location: http://example.com/\n\n--b\n', 'page.mht').ext, 'mht');
  assert.equal(txt('.encoding = "UTF-8"\nconfig.version = "8"\nvirtualHW.version = "14"\n', 'vm.vmx').ext, 'vmx');
  assert.equal(txt('program Hello;\nbegin\n  WriteLn(\'Hello\');\nend.\n', 'hello.pas').kind, 'code');
  assert.equal(txt('       IDENTIFICATION DIVISION.\n       PROGRAM-ID. HELLO.\n       STOP RUN.\n', 'hello.cob').ext, 'cob');
});


test('Build 4: structural headers and compressed names', () => {
  const Z = (n) => new Array(n).fill(0);
  const dbf = B([0x03, 126, 12, 29], u32le(1), [65, 0], [10, 0], Z(52), [0x0D], Z(10), [0x1A]);
  const vDbf = I.identify(dbf, 'people.dbf');
  assert.equal(vDbf.ext, 'dbf'); assert.equal(vDbf.kind, 'data'); assert.notEqual(vDbf.confidence, 'guess');
  assert.equal(I.identify(B(Z(40).map(() => 7)), 'x.dbf').confidence, 'guess');
  const wbmp = B([0, 0, 8, 2, 0xAA, 0x55]);
  assert.equal(I.identify(wbmp, 'pic.wbmp').ext, 'wbmp');
  assert.equal(I.identify(B(Z(6)), 'x.wbmp').confidence, 'guess');
  const fnt = Buffer.alloc(118);
  fnt.writeUInt16LE(0x0200, 0); fnt.writeUInt32LE(118, 2); fnt.write('Test font', 6, 'latin1');
  const vFnt = I.identify(new Uint8Array(fnt), 'screen.fnt');
  assert.equal(vFnt.ext, 'fnt'); assert.equal(vFnt.kind, 'font');
  assert.equal(I.identify(B([0, 2], Z(140)), 'x.fnt').confidence, 'guess');
  // Phase One IIQ from the TIFF Make tag
  const tiffMake = (make) => {
    const off = 8 + 2 + 12 + 4;
    const b = Buffer.alloc(off + make.length + 8);
    b.write('II*\0', 0, 'latin1'); b.writeUInt32LE(8, 4); b.writeUInt16LE(1, 8);
    b.writeUInt16LE(0x010F, 10); b.writeUInt16LE(2, 12); b.writeUInt32LE(make.length, 14); b.writeUInt32LE(off, 18);
    b.write(make, off, 'latin1');
    return new Uint8Array(b);
  };
  assert.equal(I.identify(tiffMake('Phase One A/S'), 'shot.iiq').ext, 'iiq');
  // Compressed data with a telling name
  const gz = B([0x1F, 0x8B, 0x08], Z(40));
  assert.equal(I.identify(gz, 'pic.svgz').ext, 'svgz');
  assert.equal(I.identify(gz, 'pic.svgz').kind, 'image');
  assert.equal(I.identify(gz, 'doc.abw').ext, 'abw');
  assert.equal(I.identify(gz, 'doc.abw').kind, 'document');
  assert.equal(I.identify(gz, 'x.rdata').ext, 'rdata');
  assert.equal(I.identify(gz, 'x.bin').ext, 'gz');
  assert.equal(I.identify(B('\xFD7zXZ\x00', Z(40)), 'x.rds').ext, 'rds');
  assert.equal(I.identify(B([0x28, 0xB5, 0x2F, 0xFD], Z(40)), 'x.orc').ext, 'orc');
  assert.equal(I.identify(B('BZh9', Z(40)), 'x.rds').ext, 'rds');
  // Plain (uncompressed) AbiWord XML
  const abw = I.identify(B('<?xml version="1.0"?><abiword xmlns="http://www.abisource.com/awml"><section/></abiword>'), 'doc.abw');
  assert.equal(abw.ext, 'abw'); assert.equal(abw.kind, 'document');
});

test('Build 5: more headers, ZIP packages and name picks', () => {
  const Z = (n) => new Array(n).fill(0);
  // Matroska audio: EBML with DocType matroska and the .mka name
  const mka = I.identify(B([0x1A, 0x45, 0xDF, 0xA3], Z(8), 'matroska', Z(30)), 'track.mka');
  assert.equal(mka.ext, 'mka'); assert.equal(mka.kind, 'audio'); assert.notEqual(mka.confidence, 'guess');
  assert.equal(I.identify(B([0x1A, 0x45, 0xDF, 0xA3], Z(40)), 'track.mkv').ext, 'mkv');
  // Apple iWork packages and iBooks
  const z = (names, file) => I.identify(B('PK\x03\x04', Z(40)), file, { zipNames: names });
  assert.equal(z(['Index/Document.iwa', 'Index/Metadata.iwa'], 'report.pages').ext, 'pages');
  assert.equal(z(['Index/CalculationEngine.iwa'], 'budget.numbers').ext, 'numbers');
  assert.equal(z(['Index/Presentation.iwa', 'Index/Slide.iwa'], 'talk.key').ext, 'key');
  assert.equal(z(['META-INF/container.xml', 'OEBPS/content.opf'], 'book.ibooks').ext, 'ibooks');
  assert.equal(z(['META-INF/container.xml', 'OEBPS/content.opf'], 'book.epub').ext, 'epub');
  // OLE compound file with the .wps name
  const ole = B([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1], Z(40));
  assert.equal(I.identify(ole, 'letter.wps').ext, 'wps');
  assert.equal(I.identify(ole, 'data.bin').ext, 'ole');
  // Sony SR2 by name over the Sony Make tag
  const tiffMake = (make) => {
    const off = 8 + 2 + 12 + 4;
    const b = Buffer.alloc(off + make.length + 8);
    b.write('II*\0', 0, 'latin1'); b.writeUInt32LE(8, 4); b.writeUInt16LE(1, 8);
    b.writeUInt16LE(0x010F, 10); b.writeUInt16LE(2, 12); b.writeUInt32LE(make.length, 14); b.writeUInt32LE(off, 18);
    b.write(make, off, 'latin1');
    return new Uint8Array(b);
  };
  assert.equal(I.identify(tiffMake('SONY'), 'shot.sr2').ext, 'sr2');
  assert.equal(I.identify(tiffMake('SONY'), 'shot.arw').ext, 'arw');
  // ZPAQ and StuffIt
  assert.equal(I.identify(B('7kSt', Z(40)), 'backup.zpaq').ext, 'zpaq');
  assert.equal(I.identify(B('zPQ', [5], Z(40)), 'backup.zpaq').ext, 'zpaq');
  assert.equal(I.identify(B('zPQ', [0], Z(40)), 'backup.zpaq').confidence, 'guess');
  assert.equal(I.identify(B('SIT!rLau', Z(40)), 'old.sit').ext, 'sit');
  assert.equal(I.identify(B('StuffIt (c)1997-', Z(40)), 'new.sitx').ext, 'sitx');
  // OpenPGP armor
  const pgp = I.identify(B('-----BEGIN PGP MESSAGE-----\n\nhQEMA\n-----END PGP MESSAGE-----\n'), 'note.gpg');
  assert.equal(pgp.ext, 'gpg'); assert.equal(pgp.kind, 'data');
});
