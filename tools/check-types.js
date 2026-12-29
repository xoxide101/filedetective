#!/usr/bin/env node
/* FileCraft type checker.
   For every extension in js/types.js that claims byte or text detection, this script makes a small
   valid test file, runs the detector on it, and ticks the entry off (v: 1) only if the detector
   names the right type, agrees with the file name, and is not guessing.
   It also writes docs/extensions.csv and docs/EXTENSIONS.md.
   Usage: node tools/check-types.js [--no-write] */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const Types = require(path.join(ROOT, 'js/types.js'));
const I = require(path.join(ROOT, 'js/identify.js'));

const S = (...parts) => Uint8Array.from(Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p)))));
const Z = (n) => new Uint8Array(n);
const u32le = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const u16le = (n) => [n & 255, (n >> 8) & 255];
const u16be = (n) => [(n >> 8) & 255, n & 255];
const u32be = (n) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const PEsub = (dll, sub) => S('MZ', Z(58), u32le(64), 'PE\x00\x00', [0x64, 0x86], Z(2), Z(12), Z(2), dll ? [0x22, 0x20] : [0x22, 0x00], Z(68), u16le(sub), Z(220));
const tiffRaw = (make, dng) => {
  const n = (make ? 1 : 0) + (dng ? 1 : 0);
  const dataOff = 8 + 2 + 12 * n + 4;
  const entries = [];
  if (make) entries.push(u16le(0x010F), u16le(2), u32le(make.length), u32le(dataOff));
  if (dng) entries.push(u16le(0xC612), u16le(1), u32le(4), [1, 4, 0, 0]);
  return S('II*\x00', u32le(8), u16le(n), entries.flat(), u32le(0), make || '', Z(16));
};
const IGES = ['IGES test file, start section', 'IGES test file, global section']
  .map((line, i) => line.padEnd(72, ' ') + (i === 0 ? 'S' : 'G') + '0000001').join('\n') + '\n';
const ftyp = (brand) => S([0, 0, 0, 0x18], 'ftyp', brand, Z(16));
const RIFF = (kind) => S('RIFF', [24, 0, 0, 0], kind, Z(20));
const OLE = (names) => {
  const parts = [Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]), Buffer.alloc(512)];
  for (const n of names) parts.push(Buffer.from(n.split('').join('\x00') + '\x00\x00', 'latin1'));
  return Uint8Array.from(Buffer.concat(parts));
};
const ZIP = (names) => ({ bytes: S('PK\x03\x04', Z(40)), zipNames: names });
const ASF = S([0x30, 0x26, 0xB2, 0x75, 0x8E, 0x66, 0xCF, 0x11, 0xA6, 0xD9, 0x00, 0xAA, 0x00, 0x62, 0xCE, 0x6C], Z(40));
const PE = (dll) => S('MZ', Z(58), u32le(64), 'PE\x00\x00', [0x64, 0x86], Z(2), Z(12), Z(2), dll ? [0x22, 0x20] : [0x22, 0x00], Z(220));
const ELF = (type) => S('\x7FELF', [2, 1, 1, 0], Z(8), [type, 0], [0x3E, 0], Z(40));
const TS = (() => { const b = Z(400); [0, 188, 376].forEach((i) => { b[i] = 0x47; }); return b; })();
const M2TS = (() => { const b = Z(400); [4, 196, 388].forEach((i) => { b[i] = 0x47; }); return b; })();

/* One made test file per byte-detected extension. */
const BYTES = {
  // Images
  png: S([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], Z(40)),
  jpg: S([0xFF, 0xD8, 0xFF, 0xE0], Z(40)),
  gif: S('GIF89a', Z(40)),
  webp: RIFF('WEBP'),
  bmp: S('BM', u32le(70), Z(4), u32le(54), u32le(40), Z(30)),
  ico: S([0, 0, 1, 0, 1, 0], Z(30)),
  cur: S([0, 0, 2, 0, 1, 0], Z(30)),
  tif: S('II*\x00', Z(40)),
  psd: S('8BPS', Z(40)),
  heic: ftyp('heic'),
  avif: ftyp('avif'),
  jxl: S([0xFF, 0x0A], Z(40)),
  jp2: S([0, 0, 0, 0x0C], 'jP  ', '\r\n\x87\n', Z(30)),
  j2k: S([0xFF, 0x4F, 0xFF, 0x51], Z(40)),
  dds: S('DDS ', Z(40)),
  exr: S([0x76, 0x2F, 0x31, 0x01], Z(40)),
  xcf: S('gimp xcf ', Z(40)),
  pnm: S('P6\n1 1\n255\n', [0, 0, 0]),
  cr2: S('II*\x00', [8, 0, 0, 0], 'CR\x02\x00', Z(30)),
  cr3: ftyp('crx '),
  orf: S('IIRO', Z(40)),
  raf: S('FUJIFILMCCD-RAW', Z(40)),
  x3f: S('FOVb', Z(40)),
  rw2: S('IIU\x00', Z(40)),
  pcx: S([0x0A, 0x05, 0x01, 0x08], Z(40)),
  qoi: S('qoif', Z(40)),
  icns: S('icns', Z(40)),
  mng: S([0x8A, 0x4D, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], Z(40)),
  wmf: S([0xD7, 0xCD, 0xC6, 0x9A], Z(40)),
  emf: S([1, 0, 0, 0], Z(36), ' EMF', Z(12)),
  icc: S(Z(36), 'acsp', Z(92)),
  // Documents
  pdf: S('%PDF-1.4\nhello\n%%EOF\n', Z(20)),
  doc: OLE(['WordDocument']),
  docx: ZIP(['word/document.xml', '[Content_Types].xml']),
  xls: OLE(['Workbook']),
  xlsx: ZIP(['xl/workbook.xml']),
  ppt: OLE(['PowerPoint Document']),
  pptx: ZIP(['ppt/presentation.xml']),
  odt: ZIP(['content.xml', 'META-INF/manifest.xml']),
  ods: ZIP(['content.xml', 'META-INF/manifest.xml']),
  odp: ZIP(['content.xml', 'META-INF/manifest.xml']),
  odg: ZIP(['content.xml', 'META-INF/manifest.xml']),
  rtf: S('{\\rtf1\\ansi hello}'),
  glb: S('glTF', [2, 0, 0, 0], Z(40)),
  ps: S('%!PS-Adobe-3.0\n%%Pages: 1\n%%EOF\n'),
  eps: S('%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 8 8\n%%EOF\n'),
  xps: ZIP(['[Content_Types].xml', 'FixedDocumentSequence.fdseq', 'page.fpage']),
  vsd: OLE(['VisioDocument']),
  pub: OLE(['Quill']),
  // Ebooks
  epub: ZIP(['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/ch1.xhtml']),
  mobi: S('BOOKMOBI', Z(40)),
  pdb: S('TEXtREAd', Z(40)),
  chm: S('ITSF', Z(40)),
  lit: S('ITOLITLS', Z(40)),
  djvu: S('AT&TFORM', Z(40)),
  cbz: ZIP(['p1.png', 'p2.png', 'p3.png']),
  // Archives
  zip: ZIP(['readme.txt']),
  gz: S([0x1F, 0x8B, 0x08], Z(40)),
  bz2: S('BZh9', Z(40)),
  xz: S('\xFD7zXZ\x00', Z(40)),
  zst: S([0x28, 0xB5, 0x2F, 0xFD], Z(40)),
  lz4: S([0x04, 0x22, 0x4D, 0x18], Z(40)),
  '7z': S('7z\xBC\xAF\x27\x1C', Z(40)),
  rar: S('Rar!\x1A\x07\x00', Z(40)),
  tar: S(Z(257), 'ustar', Z(300)),
  cab: S('MSCF', Z(40)),
  z: S([0x1F, 0x9D], Z(40)),
  a: S('!<arch>\n', Z(40)),
  rpm: S([0xED, 0xAB, 0xEE, 0xDB], Z(40)),
  cpio: S('070701', Z(40)),
  wim: S('MSWIM\x00\x00\x00', Z(40)),
  deb: S('!<arch>\n', Z(40)),
  jar: ZIP(['META-INF/MANIFEST.MF', 'a/B.class']),
  apk: ZIP(['AndroidManifest.xml', 'classes.dex']),
  // Sound
  mp3: S([0xFF, 0xFB, 0x90, 0x00], Z(44)),
  wav: RIFF('WAVE'),
  flac: S('fLaC', Z(40)),
  ogg: S('OggS', Z(40)),
  opus: S('OggS', Z(24), 'OpusHead', Z(20)),
  aac: S([0xFF, 0xF1, 0x50, 0x80], Z(40)),
  wma: ASF,
  wv: S('wvpk', Z(40)),
  ape: S('MAC ', Z(40)),
  mpc: S('MPCK', Z(40)),
  au: S('.snd', Z(40)),
  snd: S('.snd', Z(40)),
  ra: S('.ra\xFD', Z(40)),
  caf: S('caff', Z(40)),
  aiff: S('FORM', [0, 0, 0, 24], 'AIFF', Z(20)),
  amr: S('#!AMR', Z(40)),
  mid: S('MThd', Z(40)),
  rmi: RIFF('RMID'),
  m4a: ftyp('M4A '),
  // Video
  mp4: ftyp('isom'),
  mov: ftyp('qt  '),
  mkv: S([0x1A, 0x45, 0xDF, 0xA3], Z(40)),
  webm: S([0x1A, 0x45, 0xDF, 0xA3], Z(16), 'webm', Z(20)),
  avi: RIFF('AVI '),
  wmv: ASF,
  flv: S('FLV\x01', Z(40)),
  mpg: S([0, 0, 1, 0xBA], Z(40)),
  ts: TS,
  m2ts: M2TS,
  '3gp': ftyp('3gp4'),
  ogv: S('OggS', Z(24), 'theora', Z(20)),
  rm: S('.RMF', Z(40)),
  mxf: S([0x06, 0x0E, 0x2B, 0x34, 0x02, 0x05, 0x01, 0x01], Z(40)),
  asf: ASF,
  swf: S('FWS', Z(40)),
  // Fonts
  ttf: S([0, 1, 0, 0, 0], Z(40)),
  otf: S('OTTO', Z(40)),
  woff: S('wOFF', Z(40)),
  woff2: S('wOF2', Z(40)),
  ttc: S('ttcf', Z(40)),
  // Programs
  exe: PE(false),
  dll: PE(true),
  elf: ELF(2),
  so: ELF(3),
  macho: S([0xCF, 0xFA, 0xED, 0xFE], [0x07, 0, 0, 1], Z(56)),
  'class': S([0xCA, 0xFE, 0xBA, 0xBE], [0, 0, 0, 52], Z(50)),
  wasm: S('\x00asm', [1, 0, 0, 0], Z(32)),
  dex: S('dex\n035\x00', Z(40)),
  luac: S('\x1BLua', Z(40)),
  // Data
  sqlite: S('SQLite format 3\x00', Z(40)),
  parquet: S('PAR1', Z(40)),
  avro: S('Obj\x01', Z(40)),
  h5: S([0x89, 0x48, 0x44, 0x46, 0x0D, 0x0A, 0x1A, 0x0A], Z(40)),
  pcap: S([0xD4, 0xC3, 0xB2, 0xA1], Z(40)),
  pcapng: S([0x0A, 0x0D, 0x0D, 0x0A], Z(40)),
  torrent: S('d8:announce14:http://x.test/4:infod6:lengthi0eee'),
  plist: S('bplist00', Z(40)),
  reg: S('regf', Z(40)),
  // Disks
  iso: S(Z(0x8001), 'CD001', Z(10)),
  dmg: S(Z(5000), 'koly', Z(508)),
  vhd: S(Z(5000), 'conectix', Z(504)),
  vhdx: S('vhdxfile', Z(40)),
  vmdk: S('KDMV', Z(40)),
  qcow2: S('QFI\xFB', Z(40)),
  vdi: S(Z(64), '<<< Oracle VM VirtualBox Disk Image >>>', Z(40)),
  // Email
  msg: OLE(['__substg1.0_0037001F']),
  // Build 3: more images, documents, archives, sound, video, fonts, programs and data
  tga: S(Z(60), 'TRUEVISION-XFILE.\x00'),
  psb: S('8BPS', [0, 0, 0, 2], Z(40)),
  jng: S([0x8B, 0x4A, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], Z(40)),
  crw: S('II\x1A\x00\x00\x00HEAPCCDR', Z(40)),
  nef: tiffRaw('NIKON CORPORATION', false),
  pef: tiffRaw('PENTAX Corporation', false),
  '3fr': tiffRaw('Hasselblad', false),
  arw: tiffRaw('SONY', false),
  dng: tiffRaw('', true),
  wpd: S('\xFFWPC', u32le(16), Z(40)),
  wri: S([0x31, 0xBE, 0, 0], Z(40)),
  lrf: S('L\x00R\x00F\x00\x00\x00', Z(40)),
  hwp: OLE(['HWP Document File']),
  arj: S('\x60\xEA', Z(40)),
  arc: S([0x1A, 0x08], Z(42)),
  dta: S('<stata_dta><header><release>117</release><byteorder>LSF</byteorder></header></stata_dta>'),
  lzh: S([0x1B, 0], '-lh5-', Z(40)),
  lha: S([0x1B, 0], '-lh5-', Z(40)),
  lzma: S([0x5D], u32le(0x100000), Z(10)),
  par2: S('PAR2\x00PKT', Z(40)),
  xar: S('xar!', Z(40)),
  crx: S('Cr24', Z(40)),
  gem: S('metadata.gz', Z(246), 'ustar', Z(300)),
  kra: ZIP(['mimetype', 'maindoc.xml', 'layers/layer1', 'mergedimage.png']),
  ora: ZIP(['mimetype', 'stack.xml', 'data/layer0.png']),
  '3mf': ZIP(['[Content_Types].xml', '3D/3dmodel.model']),
  usdz: ZIP(['model.usdc']),
  xpi: ZIP(['install.rdf']),
  ipa: ZIP(['Payload/Demo.app/Info.plist']),
  appx: ZIP(['AppxManifest.xml']),
  msix: ZIP(['AppxManifest.xml']),
  nupkg: ZIP(['_rels/.rels', 'Package.nuspec']),
  vsix: ZIP(['extension.vsixmanifest']),
  whl: ZIP(['pkg-1.0.dist-info/WHEEL']),
  egg: ZIP(['EGG-INFO/PKG-INFO']),
  aar: ZIP(['AndroidManifest.xml', 'classes.jar']),
  dsf: S('DSD ', Z(40)),
  ac3: S([0x0B, 0x77], Z(40)),
  dts: S([0x7F, 0xFE, 0x80, 0x01], Z(40)),
  xm: S('Extended Module: ', Z(40)),
  it: S('IMPM', Z(40)),
  s3m: S(Z(28), [0x1A, 16], Z(14), 'SCRM', Z(8)),
  mod: S(Z(1080), 'M.K.', Z(20)),
  tak: S('tBaK', Z(40)),
  tta: S('TTA1', Z(40)),
  ofr: S('OFR ', Z(40)),
  voc: S('Creative Voice File\x1A', Z(40)),
  wtv: S([0xB7, 0xD8, 0x00, 0x20, 0x37, 0x49, 0xDA, 0x11], Z(40)),
  f4v: ftyp('F4V '),
  vob: S([0, 0, 1, 0xBA], Z(40)),
  m2v: S([0, 0, 1, 0xB3], Z(40)),
  mts: M2TS,
  ogm: S('OggS', Z(24), '\x01video', Z(20)),
  divx: RIFF('AVI '),
  eot: S(Z(8), u32le(0x00020001), Z(22), 'LP', Z(20)),
  pfb: S([0x80, 0x01], u32le(12), '%!PS-AdobeFont', Z(10)),
  pfa: S('%!PS-AdobeFont-1.0: Test 001.000\n', Z(40)),
  pcf: S([0x01, 0x66, 0x63, 0x70], Z(40)),
  fon: S('MZ', Z(60)),
  pyc: S([0x55, 0x0D, 0x0D, 0x0A], Z(20)),
  efi: PEsub(false, 10),
  scr: PE(false),
  ocx: PE(true),
  drv: PE(true),
  sys: PE(true),
  appimage: S('\x7FELF', [2, 1, 1, 0], 'AI\x02', Z(5), [2, 0], [0x3E, 0], Z(40)),
  ko: ELF(1),
  o: ELF(1),
  msi: OLE(['_StringPool', '_Tables']),
  kdbx: S([0x03, 0xD9, 0xA2, 0x9A, 0x67, 0xFB, 0x4B, 0xB5], Z(40)),
  mdb: S(Z(0x14), 'Standard Jet DB', Z(30)),
  accdb: S(Z(0x14), 'Standard ACE DB', Z(30)),
  mdf: S([1, 0x0F, 0, 0, 0, 0], Z(510)),
  ldf: S([1, 0x0F, 0, 0, 0, 0], Z(510)),
  sas7bdat: S('SAS FILE', Z(40)),
  feather: S('FEA1', Z(40)),
  arrow: S('ARROW1', Z(40)),
  nc: S('CDF\x01', Z(40)),
  jks: S([0xFE, 0xED, 0xFE, 0xED], Z(40)),
  crt: S([0x30, 0x82, 0x00, 0x20], Z(32)), cer: S([0x30, 0x82, 0x00, 0x20], Z(32)), der: S([0x30, 0x82, 0x00, 0x20], Z(32)), p12: S([0x30, 0x82, 0x00, 0x20], Z(32)), pfx: S([0x30, 0x82, 0x00, 0x20], Z(32)),
  mat: S('MATLAB 5.0 MAT-file', Z(20)),
  dwg: S('AC1027', Z(40)),
  '3ds': S([0x4D, 0x4D], u32le(32), u32le(3), Z(22)),
  blend: S('BLENDER-v300', Z(20)),
  fbx: S('Kaydara FBX Binary  ', [0, 0x1A, 0], Z(30)),
  lwo: S('FORM', [0, 0, 0, 24], 'LWO2', Z(20)),
  usd: S('PXR-USDC', Z(40)),
  e01: S('EVF\x09\x0D\x0A\xFF\x00', Z(40)),
  aff: S('AFF10\r\n', Z(40)),
  nrg: S(Z(5000), 'NER5', Z(8)),
  // Build 4: structural headers and compressed data by name
  dbf: S([0x03, 126, 12, 29], u32le(1), u16le(65), u16le(10), Z(52), [0x0D], Z(10), [0x1A]),
  wbmp: S([0, 0, 8, 2, 0xAA, 0x55]),
  fnt: S([0x00, 0x02], u32le(118), 'Test font', Z(103)),
  iiq: tiffRaw('Phase One A/S', false),
  svgz: S([0x1F, 0x8B, 0x08], Z(40)),
  abw: S([0x1F, 0x8B, 0x08], Z(40)),
  rdata: S([0x1F, 0x8B, 0x08], Z(40)),
  rds: S('\xFD7zXZ\x00', Z(40)),
  orc: S([0x28, 0xB5, 0x2F, 0xFD], Z(40)),
  // Build 5: more headers, ZIP packages and name picks
  mka: S([0x1A, 0x45, 0xDF, 0xA3], Z(8), 'matroska', Z(30)),
  pages: ZIP(['Index/Document.iwa', 'Index/Metadata.iwa']),
  numbers: ZIP(['Index/CalculationEngine.iwa', 'Index/Tables/DataList.iwa']),
  key: ZIP(['Index/Presentation.iwa', 'Index/Slide.iwa']),
  ibooks: ZIP(['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/ch1.xhtml']),
  wps: OLE(['Hello']),
  sr2: tiffRaw('SONY', false),
  zpaq: S('7kSt', Z(40)),
  sit: S('SIT!rLau', Z(40)),
  sitx: S('StuffIt (c)1997-', Z(40)),
  // Build 9: Wikipedia list batch
  lnk: S('\x4C\x00\x00\x00\x01\x14\x02\x00\x00\x00\x00\x00\xC0\x00\x00\x00\x00\x00\x00\x46', Z(40)),
  dcm: S(Z(128), 'DICM', Z(40)),
  shp: S([0, 0, 0x27, 0x0A], Z(24), [0xE8, 0x03, 0x00, 0x00], Z(40)),
  evtx: S('ElfFile\x00', Z(40)),
  pst: S('!BDN', Z(40)),
  ost: S('!BDN', Z(40)),
  ani: RIFF('ACON'),
  sf2: RIFF('sfbk'),
  bam: S([0x1F, 0x8B, 0x08, 0x00], Z(40)),
  icm: S(Z(36), 'acsp', Z(92)),
  // Build 10: Library of Congress format list batch
  dpx: S('SDPX', Z(40)),
  e57: S(Z(8), 'ASTM-E57', Z(40)),
  las: S('LASF', Z(40)),
  u3d: S('U3D\x00', Z(40)),
  woz: S('WOZ2', Z(40)),
  a2r: S('A2R2', Z(40)),
  nsv: S('NSVf', Z(40)),
  shn: S('ajkg', Z(40)),
  sav: S('$FL2@(#)', Z(40)),
  tnef: S([0x78, 0x9F, 0x3E, 0x22], Z(40)),
  gpkg: S('SQLite format 3\x00', Z(52), 'GPKG', Z(40)),
  cdf: S('CDF\x01', Z(40)),
  vrm: S('glTF', [2, 0, 0, 0], Z(40)),
  mrw: tiffRaw('MINOLTA', false),
  xlsb: ZIP(['xl/workbook.bin']),
  // Build 11: file-extensions.org system files batch
  evt: S([0x30, 0, 0, 0], 'LfLe', Z(40)),
  pf: S(Z(4), 'SCCA', Z(40)),
  mdmp: S('MDMP', Z(40)),
  hdmp: S('MDMP', Z(40)),
  kdmp: S('PAGEDU64', Z(40)),
  hlp: S('?_\x03\x00', Z(40)),
  bom: S('BOMStore', Z(40)),
  swp: S('b0VIM 9.0\x00', Z(40)),
  nib: S('bplist00', Z(40)),
  bcd: S('regf', Z(40)),
  hiv: S('regf', Z(40)),
  tlb: OLE(['Hello']),
  shs: OLE(['Hello']),
  // Build 12: file-extensions.org categories batch
  czi: S('ZISRAWFILE', Z(40)),
  nrw: tiffRaw('NIKON CORPORATION', false),
  srw: tiffRaw('SAMSUNG', false),
  erf: tiffRaw('SEIKO EPSON CORP.', false),
  rwl: tiffRaw('LEICA CAMERA AG', false),
  awb: S('#!AMR-WB\n', Z(40)),
  eac3: S([0x0B, 0x77], Z(40)),
  '8svx': S('FORM', [32, 0, 0, 0], '8SVX', Z(20)),
  rmid: RIFF('RMID'),
  ivf: S('DKIF', [0, 0, 0x20, 0], 'AV01', Z(40)),
  ar: S('!<arch>\n', Z(40)),
  aab: ZIP(['BundleConfig.pb', 'base/manifest/AndroidManifest.xml']),
  appxbundle: ZIP(['AppxMetadata/AppxBundleManifest.xml']),
  nes: S('NES\x1A', Z(40)),
  z64: S([0x80, 0x37, 0x12, 0x40], Z(40)),
  v64: S([0x37, 0x80, 0x40, 0x12], Z(40)),
  n64: S([0x40, 0x12, 0x37, 0x80], Z(40)),
  adf: S('DOS\x00', Z(40)),
  chd: S('MComprHD', Z(40)),
  cso: S('CISO', u32le(0x1000), u32le(0x18), Z(40)),
  webloc: S('bplist00', Z(40)),
  // Build 13: file-extensions.org categories, second batch
  dff: S('FRM8', [0, 0, 0, 0, 0, 0, 0, 40], 'DSD ', Z(60)),
  dms: S('DMS!', Z(40)),
  ipf: S('CAPS', Z(40)),
  '2mg': S('2IMG', Z(40)),
  tzx: S('ZXTape!\x1A', Z(40)),
  gba: S(Z(4), [0x24, 0xFF, 0xAE, 0x51, 0x69, 0x9A, 0xA2, 0x21], Z(40)),
  shx: S([0, 0, 0x27, 0x0A], Z(24), [0xE8, 0x03, 0x00, 0x00], Z(40)),
  kmz: ZIP(['doc.kml']),
  qcow: S('QFI\xFB', [0, 0, 0, 1], Z(40)),
  swm: S('MSWIM\x00\x00\x00', Z(40)),
  esd: S('MSWIM\x00\x00\x00', Z(40)),
  oft: OLE(['__substg1.0_0037001F']),
  vss: OLE(['VisioDocument']),
  vst: OLE(['VisioDocument']),
  kdc: tiffRaw('EASTMAN KODAK COMPANY', false),
  dcr: tiffRaw('EASTMAN KODAK COMPANY', false),
  mef: tiffRaw('Mamiya-OP Co.,Ltd.', false),
  fff: tiffRaw('Hasselblad', false),
};

/* One made text sample per text-detected extension. */
const TEXT = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>',
  txt: 'Just some plain words in a line.\nAnother line follows here.\n',
  md: '# Title\n\nSome **bold** text.\n',
  rst: 'Title\n=====\n\nA paragraph.\n',
  adoc: '= Title\n\nA paragraph.\n',
  org: '* Heading\nA note.\n',
  tex: '\\documentclass{article}\n\\begin{document}Hi\\end{document}\n',
  bib: '@book{key, title={A Book}}\n',
  csv: 'name,age\nAda,36\nGrace,45\n',
  tsv: 'name\tage\nAda\t36\nGrace\t45\n',
  html: '<!DOCTYPE html><html><body><p>Hi</p></body></html>',
  xml: '<?xml version="1.0"?><note><to>Ada</to></note>',
  json: '{"name":"FileCraft","ok":true}',
  jsonl: '{"a":1}\n{"a":2}\n',
  ndjson: '{"a":1}\n{"a":2}\n',
  geojson: '{"type":"FeatureCollection","features":[]}',
  ipynb: '{"cells":[],"nbformat":4,"nbformat_minor":5}',
  webmanifest: '{"name":"FileCraft","short_name":"FC"}',
  yaml: 'title: Notes\nitems:\n  - one\n',
  toml: 'title = "Notes"\n[owner]\nname = "Ada"\n',
  ini: '[section]\nkey=value\n',
  properties: 'color=blue\nsize=2\n',
  env: 'APP_MODE=test\n',
  log: '2026-01-01 start ok\n',
  nfo: 'Release notes\n',
  srt: '1\n00:00:01,000 --> 00:00:02,000\nHello\n',
  vtt: 'WEBVTT\n\n00:00.000 --> 00:01.000\nHello\n',
  ass: '[Script Info]\nTitle: Test\n',
  ssa: '[Script Info]\nTitle: Test\n',
  sub: '{1}{1}Hello\n',
  lrc: '[00:01.00]Hello\n',
  sfv: 'file.txt 1234ABCD\n',
  m3u: '#EXTM3U\nsong.mp3\n',
  m3u8: '#EXTM3U\n#EXTINF:1,Song\nseg0.ts\n',
  pls: '[playlist]\nFile1=song.mp3\n',
  js: 'const answer = 42;\n',
  ts: 'let n: number = 1;\n',
  jsx: 'const A = () => <div />;\n',
  tsx: 'export const A = () => <div />;\n',
  css: 'body { color: red; }\n',
  scss: '$c: red;\nbody { color: $c; }\n',
  sass: '$c: red\nbody\n  color: $c\n',
  less: '@c: red;\nbody { color: @c; }\n',
  py: 'print("hi")\n',
  rb: 'puts "hi"\n',
  go: 'package main\n\nfunc main() {}\n',
  rs: 'fn main() {}\n',
  c: '#include <stdio.h>\nint main(void) { return 0; }\n',
  h: 'int add(int a, int b);\n',
  cpp: '#include <iostream>\nint main() { return 0; }\n',
  hpp: 'int add(int a, int b);\n',
  cs: 'class A {}\n',
  java: 'class A {}\n',
  kt: 'fun main() {}\n',
  kts: 'val x = 1\n',
  swift: 'print("hi")\n',
  php: '<?php echo "hi";\n',
  sh: 'echo hi\n',
  bash: 'echo hi\n',
  zsh: 'echo hi\n',
  fish: 'echo hi\n',
  bat: '@echo off\necho hi\n',
  cmd: '@echo off\necho hi\n',
  ps1: 'Write-Host "hi"\n',
  lua: 'print("hi")\n',
  pl: 'print "hi";\n',
  r: 'x <- 1\n',
  dart: 'void main() {}\n',
  vue: 'export default { name: "A" };\n',
  svelte: 'let count = 0;\n',
  graphql: 'query { book { title } }\n',
  diff: '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n',
  patch: '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n',
  dockerfile: 'FROM scratch\n',
  cmake: 'cmake_minimum_required(VERSION 3.10)\n',
  mk: 'all:\n\techo hi\n',
  gradle: 'plugins { id "java" }\n',
  proto: 'syntax = "proto3";\nmessage A {}\n',
  asm: 'mov ax, 1\n',
  s: 'mov %eax, 1\n',
  hs: 'main = putStrLn "hi"\n',
  ex: 'defmodule A do\nend\n',
  exs: 'IO.puts("hi")\n',
  erl: '-module(a).\n',
  clj: '(defn f [] 1)\n',
  cljs: '(ns a)\n',
  scala: 'object A {}\n',
  groovy: 'println "hi"\n',
  vb: 'Module A\nEnd Module\n',
  vbs: 'MsgBox "hi"\n',
  fs: 'let x = 1\n',
  fsx: 'printfn "hi"\n',
  elm: 'module A exposing (..)\n',
  nim: 'echo "hi"\n',
  zig: 'const std = @import("std");\n',
  jl: 'println("hi")\n',
  tcl: 'puts "hi"\n',
  awk: 'BEGIN { print "hi" }\n',
  coffee: 'square = (x) -> x * x\n',
  sql: 'SELECT 1;\n',
  fb2: '<?xml version="1.0"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><body><p>Hi</p></body></FictionBook>',
  eml: 'From: Ada <ada@example.com>\nTo: Bob <bob@example.com>\nSubject: Hello\n\nHi Bob.\n',
  vcf: 'BEGIN:VCARD\nVERSION:3.0\nFN:Ada Lovelace\nEND:VCARD\n',
  ics: 'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nSUMMARY:Hi\nEND:VEVENT\nEND:VCALENDAR\n',
  pem: '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n',
  // Build 3: more pictures, 3D models, fonts, data, feeds, XML types, code and saved pages
  hdr: '#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 1\n',
  xpm: '/* XPM */\nstatic char *test[] = {\n"1 1 1 1",\n"a c #000000",\n"a"\n};\n',
  xbm: '#define test_width 8\n#define test_height 8\nstatic unsigned char test_bits[] = { 0x00 };\n',
  vrml: '#VRML V2.0 utf8\nShape { geometry Box {} }\n',
  wrl: '#VRML V2.0 utf8\nShape { geometry Box {} }\n',
  usd: '#usda 1.0\n(\n    doc = "test"\n)\ndef Xform "Root"\n{\n}\n',
  ply: 'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nend_header\n0 0 0\n1 0 0\n0 1 0\n',
  step: 'ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n',
  stp: 'ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n',
  igs: IGES,
  iges: IGES,
  dxf: '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n0\nENDSEC\n0\nEOF\n',
  obj: '# wavefront test\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n',
  stl: 'solid cube\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid cube\n',
  fbx: '; FBX 7.4.0 project file\nFBXHeaderExtension: {\n}\n',
  gltf: '{"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],"meshes":[{"primitives":[]}]}',
  dae: '<?xml version="1.0"?><COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1"><asset/></COLLADA>',
  x3d: '<?xml version="1.0"?><X3D version="3.3"><Scene/></X3D>',
  rss: '<?xml version="1.0"?><rss version="2.0"><channel><title>T</title></channel></rss>',
  atom: '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>T</title></feed>',
  opml: '<?xml version="1.0"?><opml version="2.0"><head><title>T</title></head><body/></opml>',
  kml: '<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document/></kml>',
  gpx: '<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk/></gpx>',
  nzb: '<?xml version="1.0"?><nzb xmlns="http://www.newzbin.com/DTD/2003/nzb"><file/></nzb>',
  xsd: '<?xml version="1.0"?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="a" type="xs:string"/></xs:schema>',
  xsl: '<?xml version="1.0"?><xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:template match="/"/></xsl:stylesheet>',
  fodt: '<?xml version="1.0" encoding="UTF-8"?><office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:mimetype="application/vnd.oasis.opendocument.text"><office:body><office:text/></office:body></office:document>',
  fods: '<?xml version="1.0" encoding="UTF-8"?><office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:mimetype="application/vnd.oasis.opendocument.spreadsheet"><office:body><office:spreadsheet/></office:body></office:document>',
  fodp: '<?xml version="1.0" encoding="UTF-8"?><office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:mimetype="application/vnd.oasis.opendocument.presentation"><office:body><office:presentation/></office:body></office:document>',
  mht: 'MIME-Version: 1.0\nContent-Type: multipart/related; boundary="b"\nContent-Location: http://example.com/\n\n--b\nContent-Type: text/html\n\n<p>Hi</p>\n--b--\n',
  mhtml: 'MIME-Version: 1.0\nContent-Type: multipart/related; boundary="b"\nContent-Location: http://example.com/\n\n--b\nContent-Type: text/html\n\n<p>Hi</p>\n--b--\n',
  vmx: '.encoding = "UTF-8"\nconfig.version = "8"\nvirtualHW.version = "14"\ndisplayName = "Test"\n',
  fits: 'SIMPLE  =                    T / file does conform to FITS standard\nBITPIX  =                    8 / number of bits per data pixel\nNAXIS   =                    0\nEND\n',
  afm: 'StartFontMetrics 4.1\nFontName Test\nFullName Test\nFamilyName Test\nWeight Regular\nEndFontMetrics\n',
  bdf: 'STARTFONT 2.1\nFONT -misc-fixed-medium-r-normal--8-80-75-75-c-50-iso10646-1\nSIZE 8 75 75\nENDPROPERTIES\nCHARS 1\nENDCHAR\nENDFONT\n',
  sfd: 'SplineFontDB: 3.0\nFontName: Test\nEndSplineFont\n',
  ldif: 'dn: cn=Ada,dc=example,dc=com\nobjectClass: person\ncn: Ada\nsn: Lovelace\n',
  pas: 'program Hello;\nbegin\n  WriteLn(\'Hello\');\nend.\n',
  f90: 'program hello\n  print *, "hi"\nend program hello\n',
  cob: '       IDENTIFICATION DIVISION.\n       PROGRAM-ID. HELLO.\n       STOP RUN.\n',
  cbl: '       IDENTIFICATION DIVISION.\n       PROGRAM-ID. HELLO.\n       STOP RUN.\n',
  ada: 'procedure Hello is\nbegin\n   null;\nend Hello;\n',
  d: 'import std.stdio;\nvoid main() { writeln("hi"); }\n',
  sv: 'module top;\nlogic a;\nendmodule\n',
  abw: '<?xml version="1.0"?><abiword xmlns="http://www.abisource.com/awml" version="1.0"><section><p>Hi</p></section></abiword>',
  gpg: '-----BEGIN PGP MESSAGE-----\n\nhQEMA5test\n=abcd\n-----END PGP MESSAGE-----\n',
  hqx: '(This file must be converted with BinHex 4.0)\n:!-00!*!\n',
  asp: '<%@ Language=VBScript %>\n<html><body><% Response.Write("hi") %></body></html>\n',
  aspx: '<%@ Page Language="C#" %>\n<html><body><% Response.Write("hi"); %></body></html>\n',
  // Build 9: Wikipedia list batch
  ppk: 'PuTTY-User-Key-File-2: ssh-rsa\nEncryption: none\nComment: test\n\nAAAA\n',
  cue: 'FILE "disc.bin" BINARY\n  TRACK 01 MODE1/2352\n    INDEX 01 00:00:00\n',
  desktop: '[Desktop Entry]\nType=Application\nName=Files\nExec=nautilus\n',
  url: '[InternetShortcut]\nURL=https://example.com/\n',
  ris: 'TY  - JOUR\nAU  - Doe, Jane\nTI  - A paper\nER  - \n',
  qif: '!Type:Bank\nD01/02/2026\nT-10.00\n^\n',
  ofx: 'OFXHEADER:100\nDATA:OFXSGML\n<OFX><SIGNONMSGSRSV1></SIGNONMSGSRSV1></OFX>\n',
  fasta: '>seq1 first sequence\nMKTAYIAKQRQISFVKSHFSRQ\n',
  fastq: '@read1\nACGTACGT\n+\nIIIIIIII\n',
  mol: 'water\n  test\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 O   0  0\n',
  sam: '@HD\tVN:1.6\tSO:unsorted\nread1\t0\tref\t1\t60\t4M\t*\t0\t0\tACGT\tIIII\n',
  jsonld: '{"@context":"https://schema.org","@type":"Person","name":"Ada"}\n',
  ahk: '#Requires AutoHotkey v2.0\nMsgBox "Hello"\n',
  applescript: 'tell application "Finder"\n  activate\nend tell\n',
  au3: '#include <MsgBoxConstants.au3>\nMsgBox(0, "Hi", "Hello")\n',
  bas: '10 PRINT "HELLO"\n20 END\n',
  erb: '<%= @title %>\n',
  jsp: '<%@ page language="java" %>\n<html><body><%= new java.util.Date() %></body></html>\n',
  for: '      PROGRAM HELLO\n      PRINT *, "HI"\n      END\n',
  f77: '      PROGRAM HELLO\n      PRINT *, "HI"\n      END\n',
  // Build 10: Library of Congress format list batch
  warc: 'WARC/1.0\r\nWARC-Type: warcinfo\r\nWARC-Date: 2026-01-01T00:00:00Z\r\n\r\n',
  xpt: 'HEADER RECORD*******LIBRARY HEADER RECORD!!!!!!!000000000000000000000000000000  ',
  musicxml: '<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list></score-partwise>\n',
  ttml: '<?xml version="1.0"?>\n<tt xmlns="http://www.w3.org/ns/ttml"><body><div><p>Hello</p></div></body></tt>\n',
  smil: '<?xml version="1.0"?>\n<smil xmlns="http://www.w3.org/ns/SMIL"><body><seq><img src="a.png"/></seq></body></smil>\n',
  mods: '<?xml version="1.0"?>\n<mods xmlns="http://www.loc.gov/mods/v3"><titleInfo><title>A book</title></titleInfo></mods>\n',
  mei: '<?xml version="1.0"?>\n<mei xmlns="http://www.music-encoding.org/ns/mei"><meiHead/></mei>\n',
  // Build 12: file-extensions.org categories batch
  idx: '# VobSub index file, v7 (do not modify this line!)\n\nsize: 720x480\n',
  opf: '<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id"><metadata/></package>\n',
  fb3: '<?xml version="1.0" encoding="UTF-8"?>\n<FictionBook xmlns="http://www.fictionbook.org/FictionBook3"><description/></FictionBook>\n',
  ccd: '[CloneCD]\nVersion=3\n[Disc]\nSessionInfo=00\n',
  vdx: '<?xml version="1.0"?>\n<VisioDocument xmlns="http://schemas.microsoft.com/visio/2003/xml"><Pages/></VisioDocument>\n',
  vsx: '<?xml version="1.0"?>\n<VisioDocument xmlns="http://schemas.microsoft.com/visio/2003/xml"><Pages/></VisioDocument>\n',
  vtx: '<?xml version="1.0"?>\n<VisioDocument xmlns="http://schemas.microsoft.com/visio/2003/xml"><Pages/></VisioDocument>\n',
  mab: '// <!-- <mdb:mork:z v="1.4"/> -->\n< <(a=c)> (80=Hello)\n',
  // Build 13: file-extensions.org categories, second batch
  mds: 'MEDIA DESCRIPTOR\n[Disc]\nSession 1\n',
  asx: '<asx version="3.0">\n<entry><ref href="http://example.com/a.wma"/></entry>\n</asx>\n',
  xspf: '<?xml version="1.0" encoding="UTF-8"?>\n<playlist xmlns="http://xspf.org/ns/0/" version="1"><trackList/></playlist>\n',
  osm: '<?xml version="1.0" encoding="UTF-8"?>\n<osm version="0.6" generator="test"><node id="1" lat="1.0" lon="2.0"/></osm>\n',
  inf: '[Version]\nSignature="$Windows NT$"\n[DefaultInstall]\n',
  p7b: '-----BEGIN PKCS7-----\nMIIB\n-----END PKCS7-----\n',
  csr: '-----BEGIN CERTIFICATE REQUEST-----\nMIIB\n-----END CERTIFICATE REQUEST-----\n',
  pgp: '-----BEGIN PGP MESSAGE-----\n\nabc\n-----END PGP MESSAGE-----\n',
};

function validate(t) {
  const names = Object.keys(Types.byExt);
  let sample = null, isText = false;
  if (t.how === 'text') { sample = TEXT[t.ext]; isText = true; }
  else if (t.how === 'bytes') { sample = BYTES[t.ext]; }
  else if (t.how === 'alias') {
    const target = Types.byExt[t.aliasOf];
    if (target) { isText = target.how === 'text'; sample = isText ? TEXT[t.aliasOf] : BYTES[t.aliasOf]; }
  } else {
    return { ok: false, nameOnly: true, detail: 'no byte signature; the name is the only clue' };
  }
  if (sample === undefined || sample === null) return { ok: false, detail: 'the checker has no test file for this entry' };
  const name = 'sample.' + t.ext;
  let v;
  try {
    if (isText) v = I.identify(S(String(sample)), name);
    else if (sample.bytes) v = I.identify(sample.bytes, name, { zipNames: sample.zipNames });
    else v = I.identify(sample, name);
  } catch (e) {
    return { ok: false, detail: 'detector threw: ' + e.message };
  }
  if (t.how === 'alias') {
    const want = I.canonExt(t.aliasOf);
    if (I.canonExt(v.ext) !== want) return { ok: false, detail: 'alias sample found as "' + (v.ext || v.family) + '", expected ' + want };
    if (v.nameMatches !== true) return { ok: false, detail: 'name did not agree (nameMatches=' + v.nameMatches + ')' };
    if (v.confidence === 'guess') return { ok: false, detail: 'detector guessed' };
    return { ok: true, detail: 'found as ' + v.ext + ' (' + v.family + ')' };
  }
  if (v.ext !== t.ext) return { ok: false, detail: 'found as "' + (v.ext || v.family) + '" [' + v.evidence + '], expected ' + t.ext };
  if (v.kind !== t.kind) return { ok: false, detail: 'kind is ' + v.kind + ', catalog says ' + t.kind };
  if (v.nameMatches !== true) return { ok: false, detail: 'name did not agree (nameMatches=' + v.nameMatches + ')' };
  if (v.confidence === 'guess') return { ok: false, detail: 'detector guessed (' + v.evidence + ')' };
  return { ok: true, detail: 'found as ' + v.ext + ' (' + v.family + ')' };
}

const rows = [];
let fails = 0;
for (const t of Types.types) {
  const r = validate(t);
  const validated = r.ok ? 1 : 0;
  if (!r.ok && !r.nameOnly) fails++;
  rows.push({ t, ok: r.ok, nameOnly: !!r.nameOnly, detail: r.detail, validated });
}
const checked = rows.filter((x) => x.ok).length;
const nameOnly = rows.filter((x) => x.nameOnly).length;
const broken = rows.filter((x) => !x.ok && !x.nameOnly);

/* ---- update js/types.js flags ---- */
const noWrite = process.argv.includes('--no-write');
if (!noWrite) {
  const file = path.join(ROOT, 'js/types.js');
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const entryLines = [];
  lines.forEach((ln, i) => { if (ln.startsWith("    { ext: '")) entryLines.push(i); });
  if (entryLines.length !== rows.length) throw new Error('types.js has ' + entryLines.length + ' catalog lines but ' + rows.length + ' entries');
  let changed = 0;
  rows.forEach((row, k) => {
    const idx = entryLines[k];
    const next = lines[idx].replace(/\bv: [01]\b/, 'v: ' + row.validated);
    if (next !== lines[idx]) { lines[idx] = next; changed++; }
    row.t.v = row.validated;
  });
  fs.writeFileSync(file, lines.join('\n'));
  console.log('types.js: ' + changed + ' check mark(s) changed');

  /* ---- docs/extensions.csv ---- */
  const csvCell = (s) => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
  const csv = ['extension,name,mime,kind,group,detected_by,preview,convert,checked,alias_of,note,app,todo'];
  for (const { t, ok } of rows) {
    csv.push([t.ext, t.name, t.mime, t.kind, t.group, t.how, t.pv, t.cv, ok ? 'yes' : 'no', t.aliasOf, t.note, t.app, t.todo].map(csvCell).join(','));
  }
  fs.writeFileSync(path.join(ROOT, 'docs/extensions.csv'), csv.join('\n') + '\n');

  /* ---- docs/EXTENSIONS.md ---- */
  const howLabel = { bytes: 'Bytes', text: 'Text', alias: 'Alias', name: 'Name only' };
  const md = [];
  md.push('# FileCraft extension list');
  md.push('');
  md.push('This list is made from `js/types.js`. Every extension with **Bytes**, **Text** or **Alias** has a made test file in `tools/check-types.js`. The checker runs the detector on that file and ticks the entry off only when the detector finds the right type, agrees with the file name, and does not guess.');
  md.push('');
  md.push('Run `node tools/check-types.js` in `apps/filecraft` to check again and rewrite this file. `npm test` runs it too.');
  md.push('');
  md.push('| Count | Number |');
  md.push('| --- | ---: |');
  md.push('| Extensions in the list | ' + rows.length + ' |');
  md.push('| Checked with a test file | ' + checked + ' |');
  md.push('| Checked: from bytes | ' + rows.filter((x) => x.ok && x.t.how === 'bytes').length + ' |');
  md.push('| Checked: from text | ' + rows.filter((x) => x.ok && x.t.how === 'text').length + ' |');
  md.push('| Checked: alias of a checked type | ' + rows.filter((x) => x.ok && x.t.how === 'alias').length + ' |');
  md.push('| Name only (no byte test yet) | ' + nameOnly + ' |');
  md.push('| Failing | ' + broken.length + ' |');
  md.push('');
  md.push('- **Bytes**: the detector finds this type from a byte signature or file structure.');
  md.push('- **Text**: the detector finds this type from readable text.');
  md.push('- **Alias**: another file extension for a type in `alias_of`. The test file uses the same bytes.');
  md.push('- **Name only (unsupported)**: FileCraft has no byte test for it. The guess comes from the name alone and says "Name only".');
  md.push('- **Preview** and **Convert** show what FileCraft offers for that type. Every file can also be saved with the right name and as Base64.');
  md.push('- **Apps that open it** come from the public gist “Interactive Guide to File Extensions: Descriptions & Tools” by madhurimarawat (https://gist.github.com/madhurimarawat/f30f48d700a45f397b55f64adf841536), with our own picks for the 14 unsupported types and the 7 names added from the GeeksforGeeks page “File Formats with Types and Extensions” (https://www.geeksforgeeks.org/techtips/list-of-file-formats/). An alias name uses the apps of its type.');
  md.push('');
  const unsupported = rows.filter((x) => x.nameOnly);
  md.push('## Unsupported (name only) — ' + unsupported.length);
  md.push('');
  md.push('These extensions have no byte test yet. FileCraft knows the name only and marks them **Name only**. In the app, press **Unsupported** in the Extension list to see this list, with the same app and next step for each row.');
  md.push('');
  md.push('| Extension | Type | Apps that open it | Next step |');
  md.push('| --- | --- | --- | --- |');
  for (const { t } of unsupported) md.push('| `.' + t.ext + '` | ' + t.name + ' | ' + (t.app || '—') + ' | ' + (t.todo || '—') + ' |');
  md.push('');
  let checkedGroups = Types.groups;
  for (const g of checkedGroups) {
    const list = rows.filter((x) => x.t.group === g);
    md.push('## ' + g + ' (' + list.length + ')');
    md.push('');
    md.push('| Extension | Type | Found by | Preview | Convert | Apps that open it | Checked |');
    md.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const { t, ok } of list) {
      const how = howLabel[t.how] + (t.aliasOf ? ' (.' + t.aliasOf + ')' : '');
      md.push('| `.' + t.ext + '` | ' + t.name + ' | ' + how + ' | ' + t.pv + ' | ' + t.cv + ' | ' + (t.app || '—') + ' | ' + (ok ? '✓' : '—') + ' |');
    }
    md.push('');
  }
  fs.writeFileSync(path.join(ROOT, 'docs/EXTENSIONS.md'), md.join('\n'));
}

console.log('FileCraft types: ' + rows.length + ' extensions; ' + checked + ' checked with a test file; ' + nameOnly + ' name only; ' + broken.length + ' failing.');
if (broken.length) {
  for (const b of broken) console.log('  FAIL .' + b.t.ext + ' [' + b.t.how + ']: ' + b.detail);
}
process.exit(broken.length ? 1 : 0);
