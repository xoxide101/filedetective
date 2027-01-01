/* FileCraft — test files: one small sample file for each extension in js/types.js.
   Shared by tools/check-types.js (Node) and the Extension list (Make test file).
   Most samples are tiny byte headers made to pass the detector. A few are real files the
   browser can draw or play: BMP and PNG pictures, WAV, AIFF and MIDI music, and a real
   MP3 with ID3 tags and a BMP cover. ZIP packages are real ZIP archives.
   Browser and Node. API: window.FileCraftTestFiles = { build, makeAll, has, count, bytesFor, sampleName } */
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const Zip = isNode ? require('./zip.js') : root.FileCraftZip;
  const Hash = isNode ? require('./hash.js') : root.FileCraftHash;
  const TagWrite = isNode ? require('./tagwrite.js') : root.FileCraftTagWrite;
  const Types = isNode ? require('./types.js') : root.FileCraftTypes;

  const S = (...parts) => {
    const list = parts.map((p) => {
      if (p instanceof Uint8Array) return p;
      if (typeof p === 'string') {
        const a = new Uint8Array(p.length);
        for (let i = 0; i < p.length; i++) a[i] = p.charCodeAt(i) & 255;
        return a;
      }
      if (typeof p === 'number') return Uint8Array.of(p & 255);
      return Uint8Array.from(p);
    });
    let n = 0;
    for (const a of list) n += a.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const a of list) { out.set(a, o); o += a.length; }
    return out;
  };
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
    const parts = [new Uint8Array([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]), new Uint8Array(512)];
    for (const n of names) parts.push(S(n.split('').join('\x00') + '\x00\x00'));
    return S(...parts);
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

  /* ---------- real sample builders (Build 105) ---------- */
  const XH = '<?xml version="1.0" encoding="UTF-8"?>\n';
  const GIF_1X1 = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const MP3_REAL_ID3 = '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';
  const SAMPLE_TAGS = {
    title: 'FileCraft test tone', artist: 'FileCraft', albumArtist: 'FileCraft', album: 'Test signals',
    year: '2027', genre: 'Test', track: '1/1', bpm: '120', comment: 'Made by FileCraft',
  };

  function b64(text) {
    if (typeof atob === 'function') {
      const bin = atob(text);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(text, 'base64'));
  }
  const utf8 = (s) => new TextEncoder().encode(s);
  function wr16le(b, o, v) { b[o] = v & 255; b[o + 1] = (v >> 8) & 255; }
  function wr16be(b, o, v) { b[o] = (v >> 8) & 255; b[o + 1] = v & 255; }
  function wr32le(b, o, v) { b[o] = v & 255; b[o + 1] = (v >> 8) & 255; b[o + 2] = (v >> 16) & 255; b[o + 3] = (v >>> 24) & 255; }
  function wr32be(b, o, v) { b[o] = (v >>> 24) & 255; b[o + 1] = (v >> 16) & 255; b[o + 2] = (v >> 8) & 255; b[o + 3] = v & 255; }

  /* A 64 x 40 24-bit BMP picture: sky, sun and hills. */
  function bmpPicture() {
    const w = 64, h = 40, row = Math.ceil(w * 3 / 4) * 4, size = 54 + row * h;
    const b = new Uint8Array(size);
    b[0] = 0x42; b[1] = 0x4D;
    wr32le(b, 2, size); wr32le(b, 10, 54);
    wr32le(b, 14, 40); wr32le(b, 18, w); wr32le(b, 22, h);
    wr16le(b, 26, 1); wr16le(b, 28, 24); wr32le(b, 30, 0); wr32le(b, 34, row * h);
    wr32le(b, 38, 2835); wr32le(b, 42, 2835);
    for (let y = 0; y < h; y++) {
      const py = h - 1 - y; /* positive height = bottom row first */
      for (let x = 0; x < w; x++) {
        const t = py / (h - 1);
        let r = Math.round(40 + 150 * t), g = Math.round(90 + 120 * t), bl = Math.round(200 + 40 * t);
        const dx = x - 48, dy = py - 10;
        if (dx * dx + dy * dy < 49) { r = 250; g = 220; bl = 120; }
        if (py > 26 + Math.round(3 * Math.sin(x / 7))) { r = 40; g = 110; bl = 70; }
        const o = 54 + y * row + x * 3;
        b[o] = bl; b[o + 1] = g; b[o + 2] = r;
      }
    }
    return b;
  }

  function adler32(bytes) {
    let a = 1, b = 0;
    for (let i = 0; i < bytes.length; i++) { a = (a + bytes[i]) % 65521; b = (b + a) % 65521; }
    return ((b << 16) | a) >>> 0;
  }
  function pngChunk(type, data) {
    const out = new Uint8Array(12 + data.length);
    wr32be(out, 0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    const crc = Hash.crc32(out, 4, 8 + data.length);
    wr32be(out, 8 + data.length, crc);
    return out;
  }
  /* A real 64 x 40 RGB PNG picture (stored zlib blocks, no deflate needed). */
  function pngPicture(w, h) {
    const stride = w * 3 + 1;
    const raw = new Uint8Array(stride * h);
    for (let y = 0; y < h; y++) {
      const o = y * stride;
      raw[o] = 0;
      for (let x = 0; x < w; x++) {
        const t = y / (h - 1);
        let r = Math.round(40 + 150 * t), g = Math.round(90 + 120 * t), b = Math.round(200 + 40 * t);
        const dx = x - 48, dy = y - 10;
        if (dx * dx + dy * dy < 49) { r = 250; g = 220; b = 120; }
        if (y > 26 + Math.round(3 * Math.sin(x / 7))) { r = 40; g = 110; b = 70; }
        const p = o + 1 + x * 3;
        raw[p] = r; raw[p + 1] = g; raw[p + 2] = b;
      }
    }
    const z = [0x78, 0x01];
    for (let p = 0; p < raw.length; p += 65535) {
      const part = raw.subarray(p, Math.min(raw.length, p + 65535));
      const n = part.length;
      z.push(p + n >= raw.length ? 1 : 0, n & 255, (n >> 8) & 255, (~n) & 255, ((~n) >> 8) & 255);
      for (let i = 0; i < n; i++) z.push(part[i]);
    }
    const ad = adler32(raw);
    z.push((ad >>> 24) & 255, (ad >> 16) & 255, (ad >> 8) & 255, ad & 255);
    const ihdr = new Uint8Array(13);
    wr32be(ihdr, 0, w); wr32be(ihdr, 4, h);
    ihdr[8] = 8; ihdr[9] = 2; /* 8-bit RGB */
    return S([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], pngChunk('IHDR', ihdr), pngChunk('IDAT', Uint8Array.from(z)), pngChunk('IEND', new Uint8Array(0)));
  }

  /* 8 s of 16-bit mono music at 120 BPM: kick, bass, melody and a pad. */
  function musicPcm(sr, secs) {
    const n = Math.round(sr * secs);
    const pcm = new Int16Array(n);
    const beat = 0.5, half = 0.25;
    const melody = [0, 4, 7, 4, 0, 5, 9, 5, 2, 5, 9, 5, -1, 2, 6, 2];
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const b = t % beat;
      let v = Math.exp(-b * 14) * Math.sin(2 * Math.PI * (70 - 30 * Math.min(b, 0.2)) * b) * 0.85;
      const mstep = Math.floor(t / half) % melody.length;
      const mt = t % half;
      const f = 440 * Math.pow(2, melody[mstep] / 12);
      v += Math.sin(2 * Math.PI * f * t) * 0.22 * Math.exp(-mt * 4);
      v += Math.sin(2 * Math.PI * 110 * t) * 0.14 * Math.exp(-b * 4);
      v += Math.sin(2 * Math.PI * 220 * t) * 0.05;
      pcm[i] = Math.max(-32767, Math.min(32767, Math.round(v * 12000)));
    }
    return pcm;
  }
  function wavMusic() {
    const sr = 11025, pcm = musicPcm(sr, 8);
    const dataLen = pcm.length * 2, out = new Uint8Array(44 + dataLen);
    const asc = (off, s) => { for (let i = 0; i < s.length; i++) out[off + i] = s.charCodeAt(i); };
    asc(0, 'RIFF'); wr32le(out, 4, 36 + dataLen); asc(8, 'WAVE');
    asc(12, 'fmt '); wr32le(out, 16, 16); wr16le(out, 20, 1); wr16le(out, 22, 1);
    wr32le(out, 24, sr); wr32le(out, 28, sr * 2); wr16le(out, 32, 2); wr16le(out, 34, 16);
    asc(36, 'data'); wr32le(out, 40, dataLen);
    for (let i = 0; i < pcm.length; i++) { const v = pcm[i]; out[44 + i * 2] = v & 255; out[44 + i * 2 + 1] = (v >> 8) & 255; }
    return out;
  }
  function ext80(v) {
    const out = new Uint8Array(10);
    if (!(v > 0)) return out;
    const exp = Math.floor(Math.log2(v));
    let mant = BigInt(Math.round(v)) << BigInt(63 - exp);
    const e = 16383 + exp;
    out[0] = (e >> 8) & 0x7F; out[1] = e & 255;
    for (let i = 0; i < 8; i++) { out[9 - i] = Number(mant & 0xFFn); mant >>= 8n; }
    return out;
  }
  function aiffMusic() {
    const sr = 11025, pcm = musicPcm(sr, 8);
    const comm = new Uint8Array(8 + 18);
    comm.set(S('COMM'), 0); wr32be(comm, 4, 18);
    wr16be(comm, 8, 1); wr32be(comm, 10, pcm.length); wr16be(comm, 14, 16);
    comm.set(ext80(sr), 16);
    const dataLen = pcm.length * 2;
    const ssnd = new Uint8Array(16 + dataLen);
    ssnd.set(S('SSND'), 0); wr32be(ssnd, 4, 8 + dataLen);
    for (let i = 0; i < pcm.length; i++) wr16be(ssnd, 16 + i * 2, pcm[i] & 0xFFFF);
    return S('FORM', u32be(4 + comm.length + ssnd.length), 'AIFF', comm, ssnd);
  }
  /* Standard MIDI File format 1: tempo 120, 4/4, melody (piano) and bass, 4 seconds. */
  function midiMusic() {
    const TPQ = 480;
    const vlq = (n) => {
      const out = [n & 0x7F];
      n >>= 7;
      while (n) { out.unshift((n & 0x7F) | 0x80); n >>= 7; }
      return out;
    };
    const track = (events) => {
      const body = [];
      let last = 0;
      for (const e of events) { body.push(...vlq(e.tick - last), ...e.bytes); last = e.tick; }
      body.push(0, 0xFF, 0x2F, 0x00);
      return S('MTrk', u32be(body.length), Uint8Array.from(body));
    };
    const ev0 = [
      { tick: 0, bytes: [0xFF, 0x51, 0x03, 0x07, 0xA1, 0x20] }, /* 500000 us per quarter = 120 BPM */
      { tick: 0, bytes: [0xFF, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08] }, /* 4/4 */
    ];
    const notes = [60, 64, 67, 64, 60, 65, 69, 65, 62, 65, 69, 65, 59, 62, 66, 62];
    const ev1 = [{ tick: 0, bytes: [0xC0, 0x00] }];
    for (let i = 0; i < notes.length; i++) {
      ev1.push({ tick: i * TPQ, bytes: [0x90, notes[i], 96] });
      ev1.push({ tick: i * TPQ + TPQ * 3 / 4, bytes: [0x80, notes[i], 0] });
    }
    const roots = [36, 36, 34, 34, 31, 31, 33, 33];
    const ev2 = [{ tick: 0, bytes: [0xC1, 0x20] }];
    for (let i = 0; i < roots.length; i++) {
      ev2.push({ tick: i * TPQ * 2, bytes: [0x91, roots[i], 72] });
      ev2.push({ tick: i * TPQ * 2 + TPQ * 3 / 2, bytes: [0x81, roots[i], 0] });
    }
    return S('MThd', u32be(6), u16be(1), u16be(3), u16be(TPQ), track(ev0), track(ev1), track(ev2));
  }
  /* Write the sample tags and a BMP cover into an audio file when the format supports it. */
  function audioTags(bytes) {
    let out = bytes;
    if (!TagWrite) return out;
    try {
      const r = TagWrite.editTags(out, SAMPLE_TAGS);
      if (r && r.ok && r.bytes) out = r.bytes;
    } catch (e) { /* keep the plain audio */ }
    try {
      const c = TagWrite.setCover(out, { bytes: bmpPicture(), mime: 'image/bmp' });
      if (c && c.ok && c.bytes) out = c.bytes;
    } catch (e) { /* keep the audio without a cover */ }
    return out;
  }

  /* ---------- real ZIP packages ---------- */
  const XMLS = {
    'xl/_rels/workbook.xml.rels': XH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/workbook.xml': XH + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'META-INF/container.xml': XH + '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'OEBPS/ch1.xhtml': XH + '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter 1</title></head><body><h1>Chapter 1</h1><p>FileCraft test book.</p></body></html>',
    'stack.xml': XH + '<image version="0.0.3" w="64" h="40"><stack><layer name="Layer 1" src="data/layer0.png" x="0" y="0" opacity="1.0" visibility="visible" composite-op="svg:src-over"/></stack></image>',
    'install.rdf': XH + '<RDF xmlns="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><Description about="urn:mozilla:install-manifest"><name>FileCraft test</name></Description></RDF>',
    'extension.vsixmanifest': XH + '<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011"><Metadata><DisplayName>FileCraft test</DisplayName></Metadata></PackageManifest>',
    'AppxManifest.xml': XH + '<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"><Identity Name="FileCraftTest" Publisher="CN=FileCraft" Version="1.0.0.0"/></Package>',
    'AppxMetadata/AppxBundleManifest.xml': XH + '<Bundle xmlns="http://schemas.microsoft.com/appx/2013/bundle"><Identity Name="FileCraftTest" Publisher="CN=FileCraft" Version="1.0.0.0"/></Bundle>',
    'AndroidManifest.xml': XH + '<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.example.filecraft"><application android:label="FileCraft test"/></manifest>',
    'base/manifest/AndroidManifest.xml': XH + '<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.example.filecraft"/>',
    'doc.kml': XH + '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>FileCraft test</name><Placemark><name>Point</name><Point><coordinates>0,0,0</coordinates></Point></Placemark></Document></kml>',
    'Package.nuspec': XH + '<package xmlns="http://schemas.microsoft.com/packaging/2013/05/nuspec.xsd"><metadata><id>FileCraft.Test</id><version>1.0.0</version><authors>FileCraft</authors><description>FileCraft test package</description></metadata></package>',
    'FixedDocumentSequence.fdseq': XH + '<FixedDocumentSequence xmlns="http://schemas.microsoft.com/xps/2005/06"><DocumentReference Source="/page.fpage"/></FixedDocumentSequence>',
    'page.fpage': XH + '<FixedPage Width="816" Height="1056" xmlns="http://schemas.microsoft.com/xps/2005/06"/>',
    'Payload/Demo.app/Info.plist': XH + '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.example.filecraft.demo</string><key>CFBundleName</key><string>Demo</string></dict></plist>',
    '3D/3dmodel.model': XH + '<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources/><build/></model>',
  };
  /* Build 106: package parts that real readers and apps expect. */
  const ODF_EXT = ['odt', 'ods', 'odp', 'odg'];
  const PPT_NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const PPT_TREE = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
  const PPT_THEME = XH + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="FileCraft"><a:themeElements><a:clrScheme name="FileCraft"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2><a:accent1><a:srgbClr val="2563EB"/></a:accent1><a:accent2><a:srgbClr val="D97706"/></a:accent2><a:accent3><a:srgbClr val="059669"/></a:accent3><a:accent4><a:srgbClr val="DC2626"/></a:accent4><a:accent5><a:srgbClr val="7C3AED"/></a:accent5><a:accent6><a:srgbClr val="0891B2"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="FileCraft"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="FileCraft"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
  const ZIPXML = {
    'word/document.xml': XH + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>FileCraft test document</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>',
    'xl/worksheets/sheet1.xml': XH + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>FileCraft test sheet</t></is></c></row></sheetData></worksheet>',
    'OEBPS/content.opf': XH + '<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>FileCraft test book</dc:title><dc:language>en</dc:language><dc:identifier id="id">filecraft-test</dc:identifier></metadata><manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine toc="ncx"><itemref idref="ch1"/></spine></package>',
    'OEBPS/toc.ncx': XH + '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="filecraft-test"/></head><docTitle><text>FileCraft test book</text></docTitle><navMap><navPoint id="np1" playOrder="1"><navLabel><text>Chapter 1</text></navLabel><content src="ch1.xhtml"/></navPoint></navMap></ncx>',
    'styles.xml': XH + '<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2"><office:styles><style:style style:name="Standard" style:family="paragraph"/></office:styles></office:document-styles>',
    'meta.xml': XH + '<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="1.2"><office:meta><dc:title>FileCraft test</dc:title><meta:generator>FileCraft</meta:generator></office:meta></office:document-meta>',
    'maindoc.xml': XH + '<image xmlns="http://www.calligra.org/DTD/krita" width="64" height="40" colorspacename="RGBA" name="test" version="3.0"><stack><layer name="Layer 1" opacity="255" composite-op="svg:src-over" nodetype="paintlayer" filename="layers/layer1" x="0" y="0"/></stack></image>',
    'ppt/presentation.xml': XH + '<p:presentation ' + PPT_NS + '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000" type="screen4x3"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>',
    'ppt/_rels/presentation.xml.rels': XH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>',
    'ppt/theme/theme1.xml': PPT_THEME,
    'ppt/slideMasters/slideMaster1.xml': XH + '<p:sldMaster ' + PPT_NS + '><p:cSld>' + PPT_TREE + '</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>',
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': XH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>',
    'ppt/slideLayouts/slideLayout1.xml': XH + '<p:sldLayout ' + PPT_NS + ' type="blank" preserve="1"><p:cSld name="Blank">' + PPT_TREE + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>',
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': XH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>',
    'ppt/slides/slide1.xml': XH + '<p:sld ' + PPT_NS + '><p:cSld>' + PPT_TREE + '<p:sp><p:nvSpPr><p:cNvPr id="2" name="TextBox 1"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="7315200" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2400"/><a:t>FileCraft test slide</a:t></a:r><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>',
    'ppt/slides/_rels/slide1.xml.rels': XH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>',
  };
  const ZIP_EXTRA = {
    docx: ['[Content_Types].xml', '_rels/.rels'],
    xlsx: ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml'],
    pptx: ['[Content_Types].xml', '_rels/.rels', 'ppt/_rels/presentation.xml.rels', 'ppt/theme/theme1.xml', 'ppt/slideMasters/slideMaster1.xml', 'ppt/slideMasters/_rels/slideMaster1.xml.rels', 'ppt/slideLayouts/slideLayout1.xml', 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', 'ppt/slides/slide1.xml', 'ppt/slides/_rels/slide1.xml.rels'],
    odt: ['mimetype', 'styles.xml', 'meta.xml'],
    ods: ['mimetype', 'styles.xml', 'meta.xml'],
    odp: ['mimetype', 'styles.xml', 'meta.xml'],
    odg: ['mimetype', 'styles.xml', 'meta.xml'],
    epub: ['mimetype', 'OEBPS/toc.ncx'],
    ibooks: ['mimetype', 'OEBPS/toc.ncx'],
    ora: ['mimetype', 'mergedimage.png'],
    '3mf': ['_rels/.rels'],
    xps: ['_rels/.rels'],
  };
  function zipMime(ext) {
    if (ext === 'ora') return 'image/openraster';
    if (ext === 'kra') return 'application/x-krita';
    if (ext === 'epub' || ext === 'ibooks') return 'application/epub+zip';
    if (ODF_EXT.includes(ext)) return 'application/vnd.oasis.opendocument.' + ({ odt: 'text', ods: 'spreadsheet', odp: 'presentation', odg: 'graphics' })[ext];
    return 'application/octet-stream';
  }
  function odManifest(ext) {
    return XH + '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="' + zipMime(ext) + '"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/></manifest:manifest>';
  }
  const OOXML_MAIN = {
    docx: ['word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'],
    docm: ['word/document.xml', 'application/vnd.ms-word.document.macroEnabled.main+xml'],
    dotx: ['word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml'],
    dotm: ['word/document.xml', 'application/vnd.ms-word.template.macroEnabledTemplate.main+xml'],
    xlsx: ['xl/workbook.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'],
    xlsm: ['xl/workbook.xml', 'application/vnd.ms-excel.sheet.macroEnabled.main+xml'],
    xltx: ['xl/workbook.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml'],
    xltm: ['xl/workbook.xml', 'application/vnd.ms-excel.template.macroEnabled.main+xml'],
    xlam: ['xl/workbook.xml', 'application/vnd.ms-excel.addin.macroEnabled.main+xml'],
    pptx: ['ppt/presentation.xml', 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml'],
    pptm: ['ppt/presentation.xml', 'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml'],
    ppsx: ['ppt/presentation.xml', 'application/vnd.openxmlformats-officedocument.presentationml.slideshow.main+xml'],
    ppsm: ['ppt/presentation.xml', 'application/vnd.ms-powerpoint.slideshow.macroEnabled.main+xml'],
    potx: ['ppt/presentation.xml', 'application/vnd.openxmlformats-officedocument.presentationml.template.main+xml'],
    potm: ['ppt/presentation.xml', 'application/vnd.ms-powerpoint.template.macroEnabled.main+xml'],
    ppam: ['ppt/presentation.xml', 'application/vnd.ms-powerpoint.addin.macroEnabled.main+xml'],
  };
  function contentTypesXml(ext) {
    const d = '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>';
    let o = '';
    const oo = OOXML_MAIN[ext];
    if (oo) {
      o = '<Override PartName="/' + oo[0] + '" ContentType="' + oo[1] + '"/>';
      if (oo[0].indexOf('xl/') === 0) o += '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      else if (oo[0].indexOf('ppt/') === 0) o += '<Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>';
    }
    else if (ext === 'xps') o = '<Override PartName="/FixedDocumentSequence.fdseq" ContentType="application/vnd.ms-xpsdocument.fixeddocumentsequence+xml"/><Override PartName="/page.fpage" ContentType="application/vnd.ms-xpsdocument.fixedpage+xml"/>';
    else if (ext === '3mf') o = '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>';
    return XH + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + d + o + '</Types>';
  }
  function rootRels(ext) {
    const base = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
    let t = 'word/document.xml', ty = base + 'officeDocument';
    if (OOXML_MAIN[ext]) t = OOXML_MAIN[ext][0];
    else if (ext === 'xps') t = 'FixedDocumentSequence.fdseq';
    else if (ext === '3mf') { t = '3D/3dmodel.model'; ty = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel'; }
    else if (ext === 'nupkg') { t = 'Package.nuspec'; ty = 'http://schemas.microsoft.com/packaging/2010/07/manifest'; }
    return XH + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + ty + '" Target="' + t + '"/></Relationships>';
  }
  function odContent(ext) {
    const body = ext === 'ods'
      ? '<office:spreadsheet><table:table table:name="Sheet1"><table:table-row><table:table-cell office:value-type="string"><text:p>FileCraft test sheet</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet>'
      : ext === 'odp' ? '<office:presentation><draw:page draw:name="page1"/></office:presentation>'
        : ext === 'odg' ? '<office:drawing><draw:page draw:name="page1"/></office:drawing>'
          : '<office:text><text:p>FileCraft test document</text:p></office:text>';
    return XH + '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" office:version="1.2"><office:body>' + body + '</office:body></office:document-content>';
  }
  function zipEntryData(name, ext) {
    if (name === 'mimetype') return utf8(zipMime(ext));
    if (name === 'content.xml') return utf8(odContent(ext));
    if (name === 'META-INF/manifest.xml') return utf8(odManifest(ext));
    if (name === '[Content_Types].xml') return utf8(contentTypesXml(ext));
    if (name === '_rels/.rels') return utf8(rootRels(ext));
    if (ZIPXML[name]) return utf8(ZIPXML[name]);
    if (XMLS[name]) return utf8(XMLS[name]);
    const n = name.toLowerCase();
    if (n.endsWith('.png')) return pngPicture(64, 40);
    if (n.endsWith('.xml') || n.endsWith('.opf') || n.endsWith('.xhtml') || n.endsWith('.rels') || n.endsWith('.nuspec') || n.endsWith('.rdf') || n.endsWith('.kml') || n.endsWith('.fpage')) return utf8(XH + '<root/>');
    if (n.endsWith('.mf')) return utf8('Manifest-Version: 1.0\nCreated-By: FileCraft test\n\n');
    if (n.endsWith('.class')) return S([0xCA, 0xFE, 0xBA, 0xBE], Z(20));
    if (n.endsWith('.dex')) return S('dex\n035\x00', Z(40));
    if (n.endsWith('.iwa')) return S('iwah', Z(20));
    if (n.endsWith('.bin')) return S([0x09, 0x08, 0x10, 0x00], Z(40));
    if (n.endsWith('.pb')) return S([0x0A, 0x04, 0x74, 0x65, 0x73, 0x74], Z(4));
    if (n.endsWith('.usdc')) return S('PXR-USDC', Z(40));
    if (n.endsWith('.jar')) return S('PK\x03\x04', Z(20));
    if (n.endsWith('layer1')) return pngPicture(64, 40);
    if (n.endsWith('wheel')) return utf8('Wheel-Version: 1.0\nGenerator: FileCraft test\nRoot-Is-Purelib: true\nTag: py3-none-any\n');
    if (n.endsWith('pkg-info')) return utf8('Metadata-Version: 2.1\nName: filecraft-test\nVersion: 1.0\n');
    if (n === 'readme.txt') return utf8('FileCraft test archive.\n');
    return utf8('FileCraft test file: ' + name + '\n');
  }
  async function buildZip(ext, names, targetExt) {
    const all = names.slice();
    for (const x of ZIP_EXTRA[targetExt || ext] || []) if (!all.includes(x)) all.push(x);
    if (all.includes('mimetype')) { const i = all.indexOf('mimetype'); if (i > 0) { all.splice(i, 1); all.unshift('mimetype'); } }
    const files = all.map((name) => ({ name, data: zipEntryData(name, ext) }));
    return Zip.make(files);
  }

  /* ---------- name-only samples (Build 106) ---------- */
  /* A small binary sample for each name-only type. A few carry the known start block of the format
     (DIB body, DOS COM, lzip, lzop, HDF4, VPK, Doom WAD); the rest are a neutral binary placeholder.
     FileCraft has no byte check for these types, so the test sample stays Name only. */
  function nameOnlyBytes(ext) {
    if (ext === 'dib') return bmpPicture().slice(14);
    if (ext === 'com') {
      const b = new Uint8Array(280);
      b.set([0xBA, 0x09, 0x01, 0xB4, 0x09, 0xCD, 0x21, 0xB8, 0x00, 0x4C, 0xCD, 0x21]);
      const msg = 'FileCraft test$';
      for (let i = 0; i < msg.length; i++) b[0x0109 + i] = msg.charCodeAt(i);
      return b;
    }
    if (ext === 'lz') return S('LZIP', [1, 0x0C], Z(6));
    if (ext === 'lzo') return S([0x89, 0x4C, 0x5A, 0x4F, 0x00, 0x0D, 0x0A, 0x1A, 0x0A], Z(24));
    if (ext === 'hdf') return S([0x0E, 0x03, 0x13, 0x01], Z(32));
    if (ext === 'vpk') return S([0x34, 0x12, 0xAA, 0x55, 1, 0, 0, 0], Z(8));
    if (ext === 'wad') return S('PWAD', [0, 0, 0, 0, 12, 0, 0, 0], Z(4));
    return S(Z(4), 'FileCraft name-only sample: .' + ext, Z(8));
  }

  /* ---------- public API ---------- */
  function has(type) {
    if (!type) return false;
    if (type.how === 'name') return true;
    if (type.how === 'bytes') return !!(BYTES[type.ext] || type.ext === 'mid' || type.ext === 'mp3');
    if (type.how === 'text') return typeof TEXT[type.ext] === 'string';
    if (type.how === 'alias') {
      const tgt = Types && Types.byExt && Types.byExt[type.aliasOf];
      return tgt ? has(tgt) : false;
    }
    return false;
  }
  function sampleName(type, catalog) {
    const list = catalog || (Types && Types.types) || [];
    const same = list.filter((x) => x.ext === type.ext).length;
    return (same > 1 ? 'test-' + type.how : 'test') + '.' + type.ext;
  }
  async function bytesFor(type) {
    if (!type) return null;
    if (type.how === 'text') {
      const text = TEXT[type.ext];
      return typeof text === 'string' ? S(String(text)) : null;
    }
    if (type.how === 'alias') {
      const tgt = Types && Types.byExt && Types.byExt[type.aliasOf];
      if (!tgt) return null;
      const base = BYTES[tgt.ext];
      if (OOXML_MAIN[type.ext] && base && base.zipNames) return buildZip(type.ext, base.zipNames, tgt.ext);
      return bytesFor(tgt);
    }
    if (type.how === 'name') return nameOnlyBytes(type.ext);
    if (type.how !== 'bytes') return null;
    const ext = type.ext;
    if (ext === 'bmp') return bmpPicture();
    if (ext === 'png') return pngPicture(64, 40);
    if (ext === 'gif') return b64(GIF_1X1);
    if (ext === 'wav') return audioTags(wavMusic());
    if (ext === 'aiff') return audioTags(aiffMusic());
    if (ext === 'mid') return midiMusic();
    if (ext === 'mp3') return audioTags(b64(MP3_REAL_ID3));
    const base = BYTES[ext];
    if (!base) return null;
    if (base.zipNames) return buildZip(ext, base.zipNames);
    return base.bytes || base;
  }
  async function build(type, catalog) {
    if (!has(type)) return null;
    const bytes = await bytesFor(type);
    if (!bytes || !bytes.length) return null;
    let mime = type.mime || 'application/octet-stream';
    let isText = type.how === 'text';
    if (type.how === 'alias') {
      const tgt = Types && Types.byExt && Types.byExt[type.aliasOf];
      if (tgt) { if (tgt.mime) mime = tgt.mime; isText = tgt.how === 'text'; }
    }
    return { ext: type.ext, how: type.how, name: sampleName(type, catalog), mime, bytes, size: bytes.length, isText, nameOnly: type.how === 'name' };
  }
  function count(catalog) {
    return (catalog || (Types && Types.types) || []).filter((t) => has(t)).length;
  }
  async function makeAll(catalog) {
    const list = catalog || (Types && Types.types) || [];
    const out = [];
    for (const t of list) {
      if (!has(t)) continue;
      const s = await build(t, list);
      if (s) out.push(s);
    }
    return out;
  }

  const api = { build, makeAll, has, count, bytesFor, sampleName, SAMPLE_TAGS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftTestFiles = api;
})(typeof window !== 'undefined' ? window : globalThis);
