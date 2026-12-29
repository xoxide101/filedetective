/* FileCraft Identify — tells what a file is from its bytes, not only its name.
   Browser and Node. API: window.FileCraftIdentify = { identify, canonExt, matchesName, detectText, KINDS } */
(function (root) {
  'use strict';

  /* ---------- kind table ---------- */
  const KINDS = {
    image: { label: 'Image', color: '#0e7c66' },
    text: { label: 'Text', color: '#3f5a7a' },
    code: { label: 'Code', color: '#6b4ea3' },
    document: { label: 'Document', color: '#b45309' },
    sheet: { label: 'Spreadsheet', color: '#1f7a3d' },
    slides: { label: 'Presentation', color: '#c2410c' },
    ebook: { label: 'Ebook', color: '#7c3aed' },
    comic: { label: 'Comic', color: '#be185d' },
    archive: { label: 'Archive', color: '#8a6d1f' },
    audio: { label: 'Audio', color: '#0b7285' },
    video: { label: 'Video', color: '#3b5bdb' },
    font: { label: 'Font', color: '#475569' },
    executable: { label: 'Program', color: '#b91c1c' },
    data: { label: 'Data', color: '#57534e' },
    mail: { label: 'Message', color: '#0369a1' },
    model: { label: '3D model', color: '#0e7490' },
    disk: { label: 'Disk image', color: '#5b6470' },
    other: { label: 'Unknown', color: '#78716c' },
  };

  /* ---------- small byte helpers ---------- */
  const u16le = (b, o) => (b[o] | (b[o + 1] << 8)) >>> 0;
  const u16be = (b, o) => ((b[o] << 8) | b[o + 1]) >>> 0;
  const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const u32be = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  function at(b, off, sig) {
    if (off < 0 || off + sig.length > b.length) return false;
    for (let i = 0; i < sig.length; i++) if (b[off + i] !== sig.charCodeAt(i)) return false;
    return true;
  }
  function hexTail(b, off, n) {
    let s = '';
    for (let i = off; i < Math.min(b.length, off + n); i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16).toUpperCase() + (i < off + n - 1 && i < b.length - 1 ? ' ' : '');
    return s.trim();
  }
  function esc(s) { return String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])); }
  function hasUtf16(b, s) {
    if (b.length < s.length * 2) return false;
    const pat = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i++) { pat[i * 2] = s.charCodeAt(i); pat[i * 2 + 1] = 0; }
    const first = pat[0];
    for (let i = 0; i <= b.length - pat.length; i++) {
      if (b[i] !== first) continue;
      let ok = true;
      for (let j = 1; j < pat.length; j++) if (b[i + j] !== pat[j]) { ok = false; break; }
      if (ok) return true;
    }
    return false;
  }

  /* ---------- extension helpers ---------- */
  const ALIASES = {
    jpeg: 'jpg', jpe: 'jpg', jfif: 'jpg', tiff: 'tif', htm: 'html', xhtml: 'html',
    markdown: 'md', mdown: 'md', yml: 'yaml', midi: 'mid', m4v: 'mp4', mp4v: 'mp4', mpv: 'mp4',
    oga: 'ogg', ogv: 'ogg', ogx: 'ogg', spx: 'ogg', opus: 'ogg', heif: 'heic', heics: 'heic', heix: 'heic',
    azw: 'mobi', azw3: 'mobi', prc: 'mobi', kf8: 'mobi', potx: 'pptx', potm: 'pptx', sldx: 'pptx', sldm: 'pptx', ppam: 'pptx', xlam: 'xlsx', accda: 'accdb', mda: 'mdb', mdw: 'mdb', apng: 'png', mpeg: 'mpg', mpe: 'mpg', weba: 'webm',
    '3g2': '3gp', '3gpp': '3gp', jpe2: 'jpg', h263: '3gp', dot: 'doc', xlt: 'xls', pot: 'ppt',
    pps: 'ppt', ott: 'odt', ots: 'ods', otp: 'odp', sxw: 'odt', sxc: 'ods', sxi: 'odp',
    kdenlive: 'xml', cjs: 'js', mjs: 'js', pyw: 'py', hxx: 'hpp', cc: 'cpp', cxx: 'cpp',
    tsv: 'tsv', tab: 'tsv', text: 'txt', conf: 'ini', cfg: 'ini', toml: 'toml',
    pbm: 'pnm', pgm: 'pnm', ppm: 'pnm', tgz: 'gz', taz: 'gz', tbz: 'bz2', tbz2: 'bz2', txz: 'xz',
    cbr: 'rar', cb7: '7z', cbt: 'tar', m4b: 'm4a', m4r: 'm4a', aif: 'aiff', aifc: 'aiff', rmvb: 'rm', otc: 'ttc',
    docm: 'docx', dotx: 'docx', dotm: 'docx', xlsm: 'xlsx', xltx: 'xlsx', xltm: 'xlsx', pptm: 'pptx', ppsx: 'pptx', ppsm: 'pptx',
    gql: 'graphql', db: 'sqlite', sqlite3: 'sqlite', oxps: 'xps', dylib: 'macho', war: 'jar', ear: 'jar', jpx: 'jp2',
  };
  function canonExt(e) {
    e = String(e || '').toLowerCase().replace(/^\./, '');
    return ALIASES[e] || e;
  }
  function extOf(name) {
    const m = /\.([A-Za-z0-9_+-]{1,12})$/.exec(String(name || ''));
    if (!m) return '';
    const dot = String(name).lastIndexOf('.');
    if (dot <= 0 && String(name).startsWith('.')) return '';
    return m[1].toLowerCase();
  }

  /* Text-like extensions: any text detection agrees with any of these names. */
  const TEXT_EXTS = new Set(('txt text log nfo readme md markdown rst adoc org tex bib csv tsv json jsonl ndjson geojson ipynb webmanifest xml html htm xhtml reg ' +
    'yaml yml ini cfg conf toml env properties srt vtt ass ssa sub lrc m3u m3u8 pls sfv ics vcf eml mbox asp aspx ' +
    'js mjs cjs jsx ts tsx kts css scss sass less py rb go rs c h cpp cc cxx hpp cxx cs java kt swift php sh bash zsh fish bat cmd ps1 sql lua pl r dart vue svelte ' +
    'graphql gql diff patch asc pem crt key pub reg svg rtf fb2 cmake mk makefile dockerfile gradle gitignore editorconfig ' +
    'hs ex exs erl clj cljs scala groovy vb vbs fs fsx elm nim zig jl tcl awk coffee proto asm s ahk applescript au3 bas erb jsp for f77 jsonld desktop url ofx qif ris ppk fasta fastq sam mol cue xpt emlx warc vcard mab ccd idx opf inf p7b csr mds asx xspf osm').split(' '));
  /* Extensions known to name a type, but not text. */
  const BINARY_KNOWN = new Set(('png jpg gif webp bmp tif ico cur psd heic avif tga dds exr xcf jp2 j2k jxl jpg2 jng mng pcx qoi icns wmf emf glb x3f rw2 ' +
    'pdf doc docx docm dotx dotm xls xlsx xlsm xltx xltm ppt pptx pptm ppsx ppsm odt ods odp odg ott ots otp epub mobi azw azw3 prc cbz cbr cb7 cbt djvu chm lit fb2 pdb ' +
    'zip gz gzip bz2 xz 7z rar tar tgz tbz2 txz zst lz4 cab arj arc lzh lha cpio wim iso dmg vhd vhdx vmdk qcow2 vdi img bin dat ' +
    'mp3 wav flac ogg oga opus m4a m4b aac wma wv ape mpc au snd ra caf aiff aif amr mid midi mp4 m4v mkv webm avi mov wmv flv mpg mpeg ts m2ts 3gp 3g2 ogv rm rmvb mxf asf ' +
    'ttf otf woff woff2 ttc otc eot pfb pfm afm pcf bdf ' +
    'exe dll so dylib elf com msi sys o ko wasm class jar war ear apk deb rpm dmg pkg ipa appimage ' +
    'sqlite sqlite3 db parquet avro h5 hdf5 hdf mat dbf dta accdb mdb pcap pcapng torrent evtx shp dcm pst ost ani sf2 bam dpx e57 las u3d woz a2r nsv shn sav tnef gpkg mrw cdf vrm xlsb jpx evt pf mdmp hdmp kdmp hlp bom swp nib bcd hiv tlb shs czi nrw srw erf rwl awb eac3 8svx rmid ivf ar aab appxbundle nes z64 v64 n64 adf chd cso webloc ' +
    'eml msg pem der p12 pfx lnk reg plist swf icc icm dff dms ipf 2mg tzx gba shp shx kmz qcow swm esd oft vss vst kdc dcr mef fff').split(' '));

  /* Extensions with a known meaning but no byte signature: fallback by name. */
  const EXT_FALLBACK = {
    tga: ['tga', 'image/x-tga', 'image', 'TGA image', 'Truevision Targa image'],
    dds: ['dds', 'image/vnd-ms.dds', 'image', 'DDS texture', 'DirectDraw Surface texture'],
    psd: ['psd', 'image/vnd.adobe.photoshop', 'image', 'Photoshop image', 'Adobe Photoshop document'],
    raw: ['raw', 'application/octet-stream', 'data', 'RAW data', 'Camera sensor RAW data'],
    img: ['img', 'application/octet-stream', 'disk', 'Disk image', 'Raw disk image'],
    dump: ['dmp', 'application/octet-stream', 'data', 'Memory dump', 'Process memory dump'],
    dat: ['dat', 'application/octet-stream', 'data', 'DATA file', 'Generic data file'],
    bin: ['bin', 'application/octet-stream', 'data', 'Binary data', 'Binary data file'],
    db: ['db', 'application/octet-stream', 'data', 'Database file', 'Database file'],
    mdb: ['mdb', 'application/vnd.ms-access', 'data', 'Access database', 'Microsoft Access database'],
    accdb: ['accdb', 'application/msaccess', 'data', 'Access database', 'Microsoft Access database'],
    dbf: ['dbf', 'application/x-dbf', 'data', 'dBASE table', 'dBASE database table'],
    mat: ['mat', 'application/x-matlab-data', 'data', 'MATLAB data', 'MATLAB data file'],
    eot: ['eot', 'application/vnd.ms-fontobject', 'font', 'EOT font', 'Embedded OpenType font'],
    pfb: ['pfb', 'application/x-font-type1', 'font', 'Type 1 font', 'PostScript Type 1 font'],
    pcf: ['pcf', 'application/x-font-pcf', 'font', 'PCF font', 'Portable Compiled Format font'],
    bdf: ['bdf', 'application/x-font-bdf', 'font', 'BDF font', 'Glyph Bitmap Distribution Format font'],
    com: ['com', 'application/x-msdos-program', 'executable', 'DOS program', 'MS-DOS command program'],
    sys: ['sys', 'application/octet-stream', 'executable', 'System driver', 'Windows driver or system file'],
    so: ['so', 'application/x-sharedlib', 'executable', 'Shared library', 'Unix shared library'],
    img2: ['img', 'application/octet-stream', 'disk', 'Disk image', 'Disk image'],
    p12: ['p12', 'application/x-pkcs12', 'data', 'Certificate store', 'PKCS#12 key or certificate store'],
    pfx: ['pfx', 'application/x-pkcs12', 'data', 'Certificate store', 'PKCS#12 key or certificate store'],
    der: ['der', 'application/x-x509-ca-cert', 'data', 'DER certificate', 'DER encoded certificate or key'],
    torrent: ['torrent', 'application/x-bittorrent', 'data', 'Torrent file', 'BitTorrent metainfo'],
    dmp2: ['dmp', 'application/octet-stream', 'data', 'Memory dump', 'Memory dump'],
    msi: ['msi', 'application/x-msi', 'archive', 'Windows installer', 'Microsoft installer package'],
  };

  /* ---------- text sniffing ---------- */
  function detectText(bytes) {
    if (!bytes || !bytes.length) return null;
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return { enc: 'utf-8', bom: 3 };
    if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) return { enc: 'utf-16le', bom: 2 };
    if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) return { enc: 'utf-16be', bom: 2 };
    const n = Math.min(bytes.length, 8192);
    // UTF-16 without a BOM: many zero bytes on one side only
    if (n >= 8) {
      let zEven = 0, zOdd = 0;
      for (let i = 0; i < n; i++) if (bytes[i] === 0) { if (i % 2) zOdd++; else zEven++; }
      const half = n / 2;
      if (zOdd > half * 0.6 && zEven < half * 0.05) return { enc: 'utf-16le', bom: 0, guess: true };
      if (zEven > half * 0.6 && zOdd < half * 0.05) return { enc: 'utf-16be', bom: 0, guess: true };
      if (zEven + zOdd > half * 0.6) return null;
    }
    let utf8 = true;
    try {
      const td = new TextDecoder('utf-8', { fatal: true });
      td.decode(bytes.subarray(0, Math.min(bytes.length, 65536)), { stream: true });
    } catch (e) { utf8 = false; }
    // control byte share
    let ctrl = 0;
    const m = Math.min(bytes.length, 16384);
    for (let i = 0; i < m; i++) {
      const c = bytes[i];
      if (c === 9 || c === 10 || c === 13 || c === 12 || c === 8 || c === 27) continue;
      if (c < 32 || c === 127) ctrl++;
    }
    const share = ctrl / m;
    if (utf8) return share < 0.02 ? { enc: 'utf-8', bom: 0 } : null;
    // not valid UTF-8: high bytes are fine in a single-byte text, control bytes are not
    if (share < 0.01) return { enc: 'windows-1252', bom: 0, guess: true };
    return null;
  }

  /* Type catalog (js/types.js), optional: used for name-only guesses. */
  function getCatalog() {
    if (root.FileCraftTypes && root.FileCraftTypes.byExt) return root.FileCraftTypes;
    if (typeof require === 'function' && typeof module !== 'undefined') {
      try { const c = require('./types.js'); if (c && c.byExt) return c; } catch (e) { /* no catalog */ }
    }
    return null;
  }

  /* ---------- fixed signatures (offset 0 or other offsets) ---------- */
  const SIG = [
    // [offset, bytes, ext, mime, kind, family, desc]
    [0, '\x89PNG\r\n\x1a\n', 'png', 'image/png', 'image', 'PNG image', 'Portable Network Graphics image'],
    [0, '\xFF\xD8\xFF', 'jpg', 'image/jpeg', 'image', 'JPEG image', 'JPEG picture'],
    [0, 'GIF87a', 'gif', 'image/gif', 'image', 'GIF image', 'GIF picture (version 87a)'],
    [0, 'GIF89a', 'gif', 'image/gif', 'image', 'GIF image', 'GIF picture (version 89a)'],
    [0, '8BPS', 'psd', 'image/vnd.adobe.photoshop', 'image', 'Photoshop image', 'Adobe Photoshop document'],
    [0, '\x00\x00\x01\x00', 'ico', 'image/x-icon', 'image', 'ICO icon', 'Windows icon'],
    [0, '\x00\x00\x00\x0CjP  \r\n\x87\n', 'jp2', 'image/jp2', 'image', 'JPEG 2000 image', 'JPEG 2000 image'],
    [0, '\xFF\x0A', 'jxl', 'image/jxl', 'image', 'JPEG XL image', 'JPEG XL codestream'],
    [0, 'DDS ', 'dds', 'image/vnd-ms.dds', 'image', 'DDS texture', 'DirectDraw Surface texture'],
    [0, 'gimp xcf ', 'xcf', 'image/x-xcf', 'image', 'GIMP image', 'GIMP XCF project'],
    [0, '\x76\x2F\x31\x01', 'exr', 'image/x-exr', 'image', 'OpenEXR image', 'OpenEXR high dynamic range image'],
    [0, 'FUJIFILMCCD-RAW', 'raf', 'image/x-fujifilm-raf', 'image', 'Fujifilm RAW photo', 'Fujifilm camera RAW'],
    [0, 'P6\n', 'pnm', 'image/x-portable-pixmap', 'image', 'PNM image', 'Portable pixmap (colour)'],
    [0, 'P5\n', 'pnm', 'image/x-portable-graymap', 'image', 'PNM image', 'Portable graymap'],
    [0, 'P4\n', 'pnm', 'image/x-portable-bitmap', 'image', 'PNM image', 'Portable bitmap'],
    [0, 'P3\n', 'pnm', 'image/x-portable-pixmap', 'image', 'PNM image', 'Portable pixmap (ASCII colour)'],
    [0, 'P2\n', 'pnm', 'image/x-portable-graymap', 'image', 'PNM image', 'Portable graymap (ASCII)'],
    [0, 'P1\n', 'pnm', 'image/x-portable-bitmap', 'image', 'PNM image', 'Portable bitmap (ASCII)'],

    // audio / video
    [0, 'fLaC', 'flac', 'audio/flac', 'audio', 'FLAC audio', 'Free Lossless Audio Codec'],
    [0, 'MThd', 'mid', 'audio/midi', 'audio', 'MIDI music', 'Standard MIDI file'],
    [0, '\x30\x26\xB2\x75\x8E\x66\xCF\x11\xA6\xD9\x00\xAA\x00\x62\xCE\x6C', 'asf', 'video/x-ms-asf', 'video', 'Windows Media file', 'Advanced Systems Format (WMA or WMV)'],
    [0, '#!AMR', 'amr', 'audio/amr', 'audio', 'AMR audio', 'Adaptive Multi-Rate speech audio'],
    [0, 'FLV\x01', 'flv', 'video/x-flv', 'video', 'Flash video', 'FLV video'],
    [0, '\x1A\x45\xDF\xA3', 'mkv', 'video/x-matroska', 'video', 'Matroska video', 'Matroska or WebM container'],
    [0, '\x00\x00\x01\xBA', 'mpg', 'video/mpeg', 'video', 'MPEG video', 'MPEG program stream'],
    [0, '\x00\x00\x01\xB3', 'mpg', 'video/mpeg', 'video', 'MPEG video', 'MPEG video stream'],

    // documents
    [0, '%PDF-', 'pdf', 'application/pdf', 'document', 'PDF document', 'Portable Document Format'],
    [0, '%!PS', 'ps', 'application/postscript', 'document', 'PostScript file', 'PostScript page description'],
    [0, '{\\rtf', 'rtf', 'application/rtf', 'document', 'RTF document', 'Rich Text Format document'],
    [0, 'AT&TFORM', 'djvu', 'image/vnd.djvu', 'document', 'DjVu document', 'DjVu scanned document'],
    [0, 'ITSF', 'chm', 'application/vnd.ms-htmlhelp', 'ebook', 'CHM help file', 'Compiled HTML Help file'],
    [0, 'ITOLITLS', 'lit', 'application/x-ms-reader', 'ebook', 'LIT ebook', 'Microsoft Reader ebook'],
    [0, 'BOOKMOBI', 'mobi', 'application/x-mobipocket-ebook', 'ebook', 'MOBI ebook', 'Mobipocket ebook'],
    [0, 'TEXtREAd', 'pdb', 'application/vnd.palm', 'ebook', 'PalmDOC book', 'Palm database (PalmDOC)'],

    // archives
    [0, 'PK\x03\x04', 'zip', 'application/zip', 'archive', 'ZIP archive', 'ZIP compressed archive'],
    [0, 'PK\x05\x06', 'zip', 'application/zip', 'archive', 'ZIP archive', 'Empty ZIP archive'],
    [0, 'PK\x07\x08', 'zip', 'application/zip', 'archive', 'ZIP archive', 'ZIP archive (spanned)'],
    [0, 'Rar!\x1A\x07\x00', 'rar', 'application/vnd.rar', 'archive', 'RAR archive', 'RAR compressed archive (v4)'],
    [0, 'Rar!\x1A\x07\x01\x00', 'rar', 'application/vnd.rar', 'archive', 'RAR archive', 'RAR compressed archive (v5)'],
    [0, '7z\xBC\xAF\x27\x1C', '7z', 'application/x-7z-compressed', 'archive', '7-Zip archive', '7-Zip compressed archive'],
    [0, '\x1F\x8B\x08', 'gz', 'application/gzip', 'archive', 'Gzip archive', 'Gzip compressed data'],
    [0, '\xFD7zXZ\x00', 'xz', 'application/x-xz', 'archive', 'XZ archive', 'XZ compressed data'],
    [0, '\x28\xB5\x2F\xFD', 'zst', 'application/zstd', 'archive', 'Zstandard archive', 'Zstandard compressed data'],
    [0, '\x04\x22\x4D\x18', 'lz4', 'application/x-lz4', 'archive', 'LZ4 archive', 'LZ4 compressed data'],
    [0, 'MSCF', 'cab', 'application/vnd.ms-cab-compressed', 'archive', 'CAB archive', 'Microsoft Cabinet archive'],
    [0, 'MSWIM\x00\x00\x00', 'wim', 'application/x-ms-wim', 'archive', 'WIM image', 'Windows Imaging Format file'],
    [0, '!<arch>\n', 'a', 'application/x-archive', 'archive', 'Unix ar archive', 'Unix static library or package'],
    [0, '\xED\xAB\xEE\xDB', 'rpm', 'application/x-rpm', 'archive', 'RPM package', 'Red Hat package'],
    [0, '070701', 'cpio', 'application/x-cpio', 'archive', 'CPIO archive', 'Unix cpio archive (new ASCII)'],
    [0, '070702', 'cpio', 'application/x-cpio', 'archive', 'CPIO archive', 'Unix cpio archive (CRC)'],
    [0, '070707', 'cpio', 'application/x-cpio', 'archive', 'CPIO archive', 'Unix cpio archive (old ASCII)'],

    // fonts
    [0, '\x00\x01\x00\x00\x00', 'ttf', 'font/ttf', 'font', 'TrueType font', 'TrueType font'],
    [0, 'OTTO', 'otf', 'font/otf', 'font', 'OpenType font', 'OpenType font (CFF outlines)'],
    [0, 'wOFF', 'woff', 'font/woff', 'font', 'WOFF font', 'Web Open Font Format'],
    [0, 'wOF2', 'woff2', 'font/woff2', 'font', 'WOFF2 font', 'Web Open Font Format 2'],
    [0, 'ttcf', 'ttc', 'font/collection', 'font', 'TrueType collection', 'Collection of TrueType or OpenType fonts'],
    [0, 'true', 'ttf', 'font/ttf', 'font', 'TrueType font', 'TrueType font (Apple)'],

    // data / databases
    [0, 'SQLite format 3\x00', 'sqlite', 'application/vnd.sqlite3', 'data', 'SQLite database', 'SQLite 3 database'],
    [0, 'PAR1', 'parquet', 'application/vnd.apache.parquet', 'data', 'Parquet table', 'Apache Parquet column data'],
    [0, 'Obj\x01', 'avro', 'application/avro', 'data', 'Avro data', 'Apache Avro data file'],
    [0, '\x89HDF\r\n\x1A\n', 'h5', 'application/x-hdf5', 'data', 'HDF5 data', 'Hierarchical Data Format 5'],
    [0, '\xD4\xC3\xB2\xA1', 'pcap', 'application/vnd.tcpdump.pcap', 'data', 'Packet capture', 'PCAP network capture'],
    [0, '\xA1\xB2\xC3\xD4', 'pcap', 'application/vnd.tcpdump.pcap', 'data', 'Packet capture', 'PCAP network capture (big endian)'],
    [0, '\x4D\x3C\xB2\xA1', 'pcap', 'application/vnd.tcpdump.pcap', 'data', 'Packet capture', 'PCAP network capture (nanosecond)'],
    [0, '\x0A\x0D\x0D\x0A', 'pcapng', 'application/x-pcapng', 'data', 'Packet capture (pcapng)', 'PCAP Next Generation capture'],
    [0, 'bplist00', 'plist', 'application/x-plist', 'data', 'Binary property list', 'Apple binary property list'],
    [0, 'regf', 'reg', 'application/x-ms-registry', 'data', 'Registry hive', 'Windows Registry hive'],
    [0, 'Microsoft C/C++ MSF 7.00', 'pdb', 'application/octet-stream', 'data', 'Debug symbols (PDB)', 'Microsoft Program Database'],
    [0, '\x00asm', 'wasm', 'application/wasm', 'executable', 'WebAssembly module', 'WebAssembly binary module'],
    [0, 'dex\n', 'dex', 'application/x-dex', 'executable', 'Android DEX', 'Dalvik executable'],
    [0, '\x1BLua', 'luac', 'application/x-lua-bytecode', 'executable', 'Lua bytecode', 'Compiled Lua script'],
    [0, 'FWS', 'swf', 'application/x-shockwave-flash', 'video', 'Flash movie', 'Shockwave Flash (uncompressed)'],
    [0, 'CWS', 'swf', 'application/x-shockwave-flash', 'video', 'Flash movie', 'Shockwave Flash (zlib compressed)'],
    [0, 'ZWS', 'swf', 'application/x-shockwave-flash', 'video', 'Flash movie', 'Shockwave Flash (LZMA compressed)'],
    [0, '\x00\x00\x00\x14ftyp', 'mp4', 'video/mp4', 'video', 'MP4 video', 'ISO base media file'],

    // disk images and containers
    [0, 'vhdxfile', 'vhdx', 'application/x-vhdx', 'disk', 'Hyper-V disk', 'Hyper-V virtual hard disk v2'],
    [0, 'KDMV', 'vmdk', 'application/x-vmdk', 'disk', 'VMware disk', 'VMware virtual disk'],
    [0, 'QFI\xFB', 'qcow2', 'application/x-qcow2', 'disk', 'QEMU disk image', 'QEMU Copy-On-Write v2/v3 disk'],
    [0, '\x1F\x9D', 'z', 'application/x-compress', 'archive', 'Compress archive', 'Unix compress data'],
    [0, '\x1F\xA0', 'z', 'application/x-compress', 'archive', 'Compress archive', 'Unix compress data (LZH)'],

    [0, '\x00\x00\x02\x00', 'cur', 'image/x-icon', 'image', 'CUR cursor', 'Windows mouse cursor'],
    [0, 'icns', 'icns', 'image/icns', 'image', 'ICNS icon set', 'Apple icon image (ICNS)'],
    [0, '\x0A\x05\x01\x08', 'pcx', 'image/x-pcx', 'image', 'PCX image', 'PC Paintbrush image (version 5, 8-bit)'],
    [0, 'qoif', 'qoi', 'image/qoi', 'image', 'QOI image', 'Quite OK Image format'],
    [0, '\x8A\x4D\x4E\x47\x0D\x0A\x1A\x0A', 'mng', 'video/x-mng', 'image', 'MNG animation', 'Multiple-image Network Graphics'],
    [0, '\xD7\xCD\xC6\x9A', 'wmf', 'image/wmf', 'image', 'WMF image', 'Windows Metafile (vector image)'],
    [0, '\x01\x00\x09\x00\x00\x03', 'wmf', 'image/wmf', 'image', 'WMF image', 'Windows Metafile (older header)'],
    [0, '\xFF\x4F\xFF\x51', 'j2k', 'image/j2k', 'image', 'JPEG 2000 codestream', 'JPEG 2000 codestream (raw)'],
    [0, 'glTF', 'glb', 'model/gltf-binary', 'model', 'glTF 3D model', 'Binary glTF 3D model (GLB)'],
    [0, 'FOVb', 'x3f', 'image/x-sigma-x3f', 'image', 'Sigma RAW photo', 'Sigma X3F camera RAW'],
    [0, 'IIU\x00', 'rw2', 'image/x-panasonic-rw2', 'image', 'Panasonic RAW photo', 'Panasonic RW2 camera RAW'],
    [0, 'wvpk', 'wv', 'audio/wavpack', 'audio', 'WavPack audio', 'WavPack lossless audio'],
    [0, 'MAC ', 'ape', 'audio/ape', 'audio', 'Monkey\'s Audio', 'Monkey\'s Audio lossless file'],
    [0, 'MPCK', 'mpc', 'audio/musepack', 'audio', 'Musepack audio', 'Musepack (SV8) audio'],
    [0, '.snd', 'au', 'audio/basic', 'audio', 'AU audio', 'Sun/NeXT audio (AU)'],
    [0, 'caff', 'caf', 'audio/x-caf', 'audio', 'Core Audio file', 'Apple Core Audio Format'],
    [0, '.RMF', 'rm', 'application/vnd.rn-realmedia', 'video', 'RealMedia video', 'RealMedia container'],
    [0, '.ra\xFD', 'ra', 'audio/x-pn-realaudio', 'audio', 'RealAudio', 'RealAudio sound file'],
    [0, '<stata_dta>', 'dta', 'application/x-stata-dta', 'data', 'Stata data file (DTA)', 'Stata dataset (DTA)'],
    [0, '\x4C\x00\x00\x00\x01\x14\x02\x00\x00\x00\x00\x00\xC0\x00\x00\x00\x00\x00\x00\x46', 'lnk', 'application/x-ms-shortcut', 'data', 'Windows shortcut (LNK)', 'MS Windows shortcut'],
    [128, 'DICM', 'dcm', 'application/dicom', 'data', 'DICOM medical image', 'Digital Imaging and Communications in Medicine (DICOM)'],
    [0, 'ElfFile\x00', 'evtx', 'application/x-ms-evtx', 'data', 'Windows event log (EVTX)', 'Windows XML Event Log'],
    [0, '!BDN', 'pst', 'application/vnd.ms-outlook', 'data', 'Outlook data file (PST)', 'Microsoft Outlook personal folders (PST)'],
    [0, 'SDPX', 'dpx', 'image/x-dpx', 'image', 'DPX film frame (big-endian)', 'SMPTE DPX image (big-endian)'],
    [0, 'XPDS', 'dpx', 'image/x-dpx', 'image', 'DPX film frame (little-endian)', 'SMPTE DPX image (little-endian)'],
    [8, 'ASTM-E57', 'e57', 'application/e57', 'data', 'E57 point cloud', 'ASTM E57 3D point cloud (LiDAR)'],
    [0, 'LASF', 'las', 'application/vnd.las', 'data', 'LAS point cloud', 'ASPRS LAS LiDAR point cloud'],
    [0, 'U3D\x00', 'u3d', 'model/u3d', 'model', 'Universal 3D model (U3D)', 'ECMA-363 Universal 3D model'],
    [0, 'WOZ1', 'woz', 'application/octet-stream', 'disk', 'WOZ disk image (v1)', 'Apple II WOZ flux disk image'],
    [0, 'WOZ2', 'woz', 'application/octet-stream', 'disk', 'WOZ disk image (v2)', 'Apple II WOZ flux disk image'],
    [0, 'A2R2', 'a2r', 'application/octet-stream', 'disk', 'Apple II flux image (A2R)', 'Apple II A2R flux disk image'],
    [0, 'A2R3', 'a2r', 'application/octet-stream', 'disk', 'Apple II flux image (A2R)', 'Apple II A2R flux disk image'],
    [0, 'NSVf', 'nsv', 'video/x-nsv', 'video', 'NSV video (Nullsoft)', 'Nullsoft Streaming Video'],
    [0, 'ajkg', 'shn', 'audio/x-shorten', 'audio', 'Shorten audio (SHN)', 'Shorten lossless audio'],
    [0, '$FL2@(#)', 'sav', 'application/x-spss-sav', 'data', 'SPSS data file (SAV)', 'IBM SPSS system data file'],
    [0, '$FL3@(#)', 'sav', 'application/x-spss-sav', 'data', 'SPSS data file (SAV)', 'IBM SPSS system data file'],
    [0, '\x78\x9F\x3E\x22', 'tnef', 'application/vnd.ms-tnef', 'data', 'TNEF email attachment (winmail.dat)', 'Transport Neutral Encapsulation Format'],
    [4, 'SCCA', 'pf', 'application/x-ms-prefetch', 'data', 'Windows Prefetch file', 'MS Windows prefetch data'],
    [0, 'MDMP', 'mdmp', 'application/x-minidump', 'data', 'Windows minidump', 'Microsoft Windows minidump crash dump'],
    [0, 'PAGEDU64', 'kdmp', 'application/x-kdump', 'data', 'Windows kernel crash dump', 'Microsoft Windows 64-bit kernel crash dump'],
    [0, 'PAGEDUMP', 'kdmp', 'application/x-kdump', 'data', 'Windows kernel crash dump', 'Microsoft Windows 32-bit kernel crash dump'],
    [0, '?_\x03\x00', 'hlp', 'application/x-winhelp', 'document', 'Windows Help file (HLP)', 'MS Windows Help file'],
    [0, 'BOMStore', 'bom', 'application/octet-stream', 'data', 'macOS bill of materials (BOM)', 'Apple Mac OS X bill of materials'],
    [0, 'b0VIM', 'swp', 'application/x-vim-swap', 'data', 'Vim swap file', 'Vim swap file'],
    [0, 'ZISRAWFILE', 'czi', 'image/x-czi', 'image', 'Zeiss CZI microscopy image', 'Carl Zeiss microscopy image (CZI)'],
    [0, 'DKIF', 'ivf', 'video/x-ivf', 'video', 'IVF video container', 'IVF simple video container (AV1, VP8, VP9)'],
    [0, 'NES\x1A', 'nes', 'application/x-nes-rom', 'data', 'NES ROM image (iNES)', 'Nintendo Entertainment System ROM (iNES)'],
    [0, '\x80\x37\x12\x40', 'z64', 'application/x-n64-rom', 'data', 'Nintendo 64 ROM (z64)', 'Nintendo 64 ROM image (big-endian)'],
    [0, '\x37\x80\x40\x12', 'v64', 'application/x-n64-rom', 'data', 'Nintendo 64 ROM (v64)', 'Nintendo 64 ROM image (byteswapped)'],
    [0, '\x40\x12\x37\x80', 'n64', 'application/x-n64-rom', 'data', 'Nintendo 64 ROM (n64)', 'Nintendo 64 ROM image (little-endian)'],
    [0, 'DOS\x00', 'adf', 'application/octet-stream', 'disk', 'Amiga disk image (ADF)', 'Amiga Disk File (DOS bootblock)'],
    [0, 'DOS\x01', 'adf', 'application/octet-stream', 'disk', 'Amiga disk image (ADF)', 'Amiga Disk File (FFS bootblock)'],
    [0, 'MComprHD', 'chd', 'application/octet-stream', 'disk', 'MAME compressed disk image (CHD)', 'MAME Compressed Hunks of Data (CHD)'],
    [0, '\x06\x0E\x2B\x34\x02\x05\x01\x01', 'mxf', 'application/mxf', 'video', 'MXF video', 'Material Exchange Format (broadcast video)'],

    // more images, documents, archives, sound, video, fonts and data (Build 3)
    [0, '\x8BJNG\r\n\x1A\n', 'jng', 'image/x-jng', 'image', 'JPEG Network Graphic', 'JPEG Network Graphic (JNG)'],
    [0, 'L\x00R\x00F\x00\x00\x00', 'lrf', 'application/x-sony-bbeb', 'ebook', 'Sony BBeB ebook', 'Sony BBeB (LRF) ebook'],
    [0, '\x60\xEA', 'arj', 'application/x-arj', 'archive', 'ARJ archive', 'ARJ compressed archive'],
    [0, 'PAR2\x00PKT', 'par2', 'application/x-par2', 'archive', 'Parity archive (PAR2)', 'Parity archive (PAR2 recovery file)'],
    [0, 'xar!', 'xar', 'application/x-xar', 'archive', 'XAR archive', 'XAR eXtensible ARchive'],
    [0, 'Cr24', 'crx', 'application/x-chrome-extension', 'archive', 'Chrome extension package', 'Chrome extension package (CRX)'],
    [0, 'DSD ', 'dsf', 'audio/x-dsf', 'audio', 'DSD audio (DSF)', 'DSD audio (DSF)'],
    [0, '\x0B\x77', 'ac3', 'audio/ac3', 'audio', 'Dolby AC-3 audio', 'Dolby Digital (AC-3) audio'],
    [0, '\x7F\xFE\x80\x01', 'dts', 'audio/vnd.dts', 'audio', 'DTS audio', 'DTS digital audio'],
    [0, 'Extended Module: ', 'xm', 'audio/x-xm', 'audio', 'FastTracker music module', 'FastTracker II music module (XM)'],
    [0, 'IMPM', 'it', 'audio/x-it', 'audio', 'Impulse Tracker module', 'Impulse Tracker music module (IT)'],
    [0, 'tBaK', 'tak', 'audio/x-tak', 'audio', 'TAK audio', 'TAK lossless audio'],
    [0, 'TTA1', 'tta', 'audio/x-tta', 'audio', 'TTA audio', 'True Audio (TTA) lossless audio'],
    [0, 'OFR ', 'ofr', 'audio/x-ofr', 'audio', 'OptimFROG audio', 'OptimFROG lossless audio'],
    [0, 'Creative Voice File\x1A', 'voc', 'audio/x-voc', 'audio', 'Creative Voice audio', 'Creative Voice File (VOC)'],
    [0, '\xB7\xD8\x00\x207I\xDA\x11', 'wtv', 'video/x-ms-wtv', 'video', 'Windows TV recording', 'Windows Media Center TV recording (WTV)'],
    [0, '\x01fcp', 'pcf', 'application/x-font-pcf', 'font', 'PCF font', 'Portable Compiled Format font'],
    [0, 'EVF\x09\x0D\x0A\xFF\x00', 'e01', 'application/octet-stream', 'disk', 'EnCase disk image (E01)', 'EnCase Expert Witness Format image (E01)'],
    [0, 'AFF10\r\n', 'aff', 'application/octet-stream', 'disk', 'Advanced Forensic Format image', 'Advanced Forensic Format (AFF) image'],
    [0, '\xFE\xED\xFE\xED', 'jks', 'application/x-java-keystore', 'data', 'Java key store', 'Java KeyStore (JKS)'],
    [0, 'SAS FILE', 'sas7bdat', 'application/octet-stream', 'data', 'SAS data set', 'SAS data set (SAS7BDAT)'],
    [0, 'FEA1', 'feather', 'application/octet-stream', 'data', 'Feather data file', 'Feather (Arrow) data file'],
    [0, 'ARROW1', 'arrow', 'application/octet-stream', 'data', 'Apache Arrow data', 'Apache Arrow IPC file'],
    [0, 'PXR-USDC', 'usd', 'model/vnd.usd', 'model', 'Universal Scene Description', 'Universal Scene Description (USDC, binary)'],
    [0, 'CDF\x01', 'nc', 'application/x-netcdf', 'data', 'NetCDF data', 'NetCDF classic data'],
    [0, 'CDF\x02', 'nc', 'application/x-netcdf', 'data', 'NetCDF data', 'NetCDF 64-bit offset data'],
    [0, '\x31\xBE\x00\x00', 'wri', 'application/x-mswrite', 'document', 'Windows Write document', 'Microsoft Windows Write document'],
    [0, '\x32\xBE\x00\x00', 'wri', 'application/x-mswrite', 'document', 'Windows Write document', 'Microsoft Windows Write document'],

    // Build 13: file-extensions.org categories, second batch
    [0, 'FRM8', 'dff', 'audio/x-dff', 'audio', 'DSDIFF DSD audio', 'DSDIFF DSD audio bitstream (DFF)'],
    [0, 'DMS!', 'dms', 'application/x-dms', 'archive', 'Amiga DiskMasher archive (DMS)', 'Amiga DiskMasher compressed archive'],
    [0, 'CAPS', 'ipf', 'application/x-ipf', 'disk', 'CAPS IPF disk image (IPF)', 'Interchangeable Preservation Format disk image'],
    [0, '2IMG', '2mg', 'application/octet-stream', 'disk', 'Apple II 2IMG disk image', 'Apple II disk image (2IMG)'],
    [0, 'ZXTape!\x1A', 'tzx', 'application/x-tzx', 'disk', 'ZX Spectrum tape image (TZX)', 'ZX Spectrum tape image (TZX)'],
    [4, '\x24\xFF\xAE\x51\x69\x9A\xA2\x21', 'gba', 'application/x-gba-rom', 'data', 'Game Boy Advance ROM', 'Game Boy Advance ROM image'],

    // structure at other offsets
    [60, 'BOOKMOBI', '', '', '', '', ''], // placeholder removed below
  ].filter((r) => r[2]);

  // TAR: "ustar" at 257. ISO: "CD001" at 0x8001. MIDI etc above.
  // Tail markers are checked with tailAt().
  function tailAt(b, sig) {
    if (b.length < sig.length + 512) return false;
    return at(b, b.length - 512, sig) || (sig === 'koly' && at(b, b.length - 512 + 0, sig));
  }

  const MACHINE = { 0x14c: 'x86 (32-bit)', 0x8664: 'x86-64', 0xaa64: 'ARM64', 0x1c0: 'ARM', 0x1c4: 'ARMv7', 0x200: 'Itanium', 0x5032: 'RISC-V 32', 0x5064: 'RISC-V 64' };
  const ELF_MACH = { 3: 'x86', 0x3e: 'x86-64', 0x28: 'ARM', 0xb7: 'ARM64', 0xf3: 'RISC-V', 0x14: 'PowerPC', 0x15: 'PowerPC 64', 0x16: 'S/390', 8: 'MIPS', 0x102: 'LoongArch' };
  const MACHO_CPU = { 7: 'x86', 0x01000007: 'x86-64', 12: 'ARM', 0x0100000c: 'ARM64', 18: 'PowerPC', 0x01000012: 'PowerPC 64' };

  function peVerdict(b, nameExt) {
    if (!(b[0] === 0x4D && b[1] === 0x5A)) return null;
    const ne = canonExt(nameExt);
    if (b.length >= 0x40) {
      const pe = u32le(b, 0x3C);
      if (pe > 0 && pe + 24 <= b.length && at(b, pe, 'PE\x00\x00')) {
        const machine = u16le(b, pe + 4);
        const chars = u16le(b, pe + 22);
        const dll = (chars & 0x2000) !== 0;
        const cpu = MACHINE[machine] || ('machine 0x' + machine.toString(16));
        const sub = pe + 24 + 70 <= b.length ? u16le(b, pe + 24 + 68) : 0;
        const ev = 'MZ header; PE signature at byte ' + pe + ' (' + cpu + (dll ? ', DLL' : ', program') + ')';
        const info = { format: 'PE', machine: cpu, dll };
        const tag = (ext, mime, family, desc, more) => ({ ext, mime, kind: 'executable', family, desc, evidence: more ? ev + '; ' + more : ev, confidence: 'certain', via: 'magic', sub: info });
        if (sub >= 10 && sub <= 13) return tag('efi', 'application/octet-stream', 'EFI firmware program', 'EFI firmware program (PE subsystem ' + sub + ')', 'EFI subsystem ' + sub);
        if (ne === 'scr') return tag('scr', 'application/x-msdownload', 'Windows screensaver', 'Windows screensaver (PE ' + (dll ? 'library' : 'program') + ')', 'name ends in .scr');
        if (ne === 'ocx') return tag('ocx', 'application/vnd.microsoft.portable-executable', 'ActiveX control', 'ActiveX control (PE ' + (dll ? 'library' : 'program') + ')', 'name ends in .ocx');
        if (ne === 'sys') return tag('sys', 'application/octet-stream', 'Windows system driver', 'Windows driver or system file (PE ' + (dll ? 'library' : 'program') + ')', 'name ends in .sys');
        if (ne === 'drv') return tag('drv', 'application/octet-stream', 'Windows driver', 'Windows driver (PE ' + (dll ? 'library' : 'program') + ')', 'name ends in .drv');
        if (dll) return tag('dll', 'application/vnd.microsoft.portable-executable', 'Windows DLL', 'Portable Executable (PE) library', '');
        return tag('exe', 'application/x-msdownload', 'Windows program', 'Portable Executable (PE) program', '');
      }
    }
    if (ne === 'fon') return { ext: 'fon', mime: 'application/x-font', kind: 'font', family: 'Windows bitmap font', desc: 'Windows bitmap font library (FON)', evidence: 'MZ header at byte 0 (DOS or NE library); name ends in .fon', confidence: 'likely', via: 'magic' };
    return { ext: 'exe', mime: 'application/x-msdos-program', kind: 'executable', family: 'DOS program (MZ)', desc: 'MS-DOS program or stub', evidence: 'MZ header at byte 0, no PE header', confidence: 'likely', via: 'magic' };
  }

  function elfVerdict(b, nameExt) {
    if (b.length < 20 || !(b[0] === 0x7F && b[1] === 0x45 && b[2] === 0x4C && b[3] === 0x46)) return null;
    const cls = b[4] === 2 ? '64-bit' : b[4] === 1 ? '32-bit' : 'unknown class';
    const le = b[5] !== 2;
    const type = le ? u16le(b, 16) : u16be(b, 16);
    const mach = le ? u16le(b, 18) : u16be(b, 18);
    const typeName = { 1: 'relocatable object', 2: 'executable', 3: 'shared library', 4: 'core dump' }[type] || ('type ' + type);
    const cpu = ELF_MACH[mach] || ('machine ' + mach);
    const ne = canonExt(nameExt);
    const ev = '7F ELF at byte 0; ' + cls + ' ' + (le ? 'little' : 'big') + '-endian ' + cpu + ', ' + typeName;
    const base = { mime: MachMime(type), kind: 'executable', confidence: 'certain', via: 'magic', sub: { format: 'ELF', bits: b[4] === 2 ? 64 : 32, endian: le ? 'little' : 'big', machine: cpu, type: typeName } };
    if (at(b, 8, 'AI\x02')) return Object.assign({}, base, { ext: 'appimage', mime: 'application/x-executable', family: 'Linux AppImage', desc: 'Linux AppImage program (ELF with an embedded image)', evidence: ev + '; AppImage mark 41 49 02 at byte 8' });
    if (type === 1 && ne === 'ko') return Object.assign({}, base, { ext: 'ko', mime: 'application/x-object', family: 'Linux kernel module', desc: 'Linux kernel module (ELF relocatable object)', evidence: ev + '; name ends in .ko' });
    if (type === 1 && ne === 'o') return Object.assign({}, base, { ext: 'o', mime: 'application/x-object', family: 'Compiled object file', desc: 'Compiled object file (ELF relocatable)', evidence: ev + '; name ends in .o' });
    if (type === 3) return Object.assign({}, base, { ext: 'so', family: 'ELF shared library', desc: 'ELF ' + cls + ' shared library for ' + cpu, evidence: ev });
    return Object.assign({}, base, { ext: 'elf', family: 'ELF program', desc: 'ELF ' + cls + ' ' + typeName + ' for ' + cpu, evidence: ev });
  }
  function MachMime(type) { return type === 3 ? 'application/x-sharedlib' : 'application/x-executable'; }

  function machoVerdict(b) {
    if (b.length < 8) return null;
    const be = (x) => x;
    let cpu = 0, bits = 64, fat = false;
    const u32 = u32be(b, 0);
    if (u32 === 0xCAFEBABE) {
      const n = u32be(b, 4);
      if (n <= 0x20) { fat = true; cpu = 0; }
      else {
        const major = u16be(b, 6); const minor = u16be(b, 4);
        if (major >= 20 && major <= 80) {
          const names = { 45: 'Java 1.1', 46: 'Java 1.2', 47: 'Java 1.3', 48: 'Java 1.4', 49: 'Java 5', 50: 'Java 6', 51: 'Java 7', 52: 'Java 8', 53: 'Java 9', 54: 'Java 10', 55: 'Java 11', 56: 'Java 12', 57: 'Java 13', 58: 'Java 14', 59: 'Java 15', 60: 'Java 16', 61: 'Java 17', 62: 'Java 18', 63: 'Java 19', 64: 'Java 20', 65: 'Java 21' };
          return { ext: 'class', mime: 'application/java-vm', kind: 'executable', family: 'Java class file', desc: 'Compiled Java class (version ' + major + '.' + minor + (names[major] ? ', ' + names[major] : '') + ')', evidence: 'CAFE BABE class header at byte 0; class version ' + major + '.' + minor, confidence: 'certain', via: 'magic', sub: { format: 'Java class', major } };
        }
        return null;
      }
    } else if (u32 === 0xFEEDFACE) { cpu = u32be(b, 4); bits = 32; }
    else if (u32 === 0xCEFAEDFE) { cpu = u32le(b, 4); bits = 32; }
    else if (u32 === 0xFEEDFACF) { cpu = u32be(b, 4); bits = 64; }
    else if (u32 === 0xCFFAEDFE) { cpu = u32le(b, 4); bits = 64; }
    else return null;
    if (fat) {
      return { ext: 'macho', mime: 'application/x-mach-binary', kind: 'executable', family: 'macOS universal binary', desc: 'Mach-O universal binary with several architectures', evidence: 'CAFE BABE fat header with ' + u32be(b, 4) + ' architectures', confidence: 'certain', via: 'magic', sub: { format: 'Mach-O', fat: true } };
    }
    const c = MACHO_CPU[cpu] || ('CPU 0x' + cpu.toString(16));
    return { ext: 'macho', mime: 'application/x-mach-binary', kind: 'executable', family: 'macOS program (Mach-O)', desc: 'Mach-O ' + bits + '-bit program for ' + c, evidence: 'Mach-O header at byte 0; ' + bits + '-bit ' + c, confidence: 'certain', via: 'magic', sub: { format: 'Mach-O', bits, machine: c } };
  }

  function ftypVerdict(b) {
    if (b.length < 12 || !at(b, 4, 'ftyp')) return null;
    let brand = '';
    for (let i = 8; i < 12; i++) brand += String.fromCharCode(b[i]);
    const table = {
      'qt  ': ['mov', 'video/quicktime', 'video', 'QuickTime movie', 'QuickTime movie container'],
      'isom': ['mp4', 'video/mp4', 'video', 'MP4 video', 'ISO base media MP4 video'],
      'iso2': ['mp4', 'video/mp4', 'video', 'MP4 video', 'ISO base media MP4 video'],
      'iso3': ['mp4', 'video/mp4', 'video', 'MP4 video', 'ISO base media MP4 video'],
      'iso4': ['mp4', 'video/mp4', 'video', 'MP4 video', 'ISO base media MP4 video'],
      'iso5': ['mp4', 'video/mp4', 'video', 'MP4 video', 'ISO base media MP4 video'],
      'iso6': ['mp4', 'video/mp4', 'video', 'MP4 video', 'ISO base media MP4 video'],
      'mp41': ['mp4', 'video/mp4', 'video', 'MP4 video', 'MP4 video'],
      'mp42': ['mp4', 'video/mp4', 'video', 'MP4 video', 'MP4 video'],
      'avc1': ['mp4', 'video/mp4', 'video', 'MP4 video', 'MP4 video (H.264)'],
      'M4V ': ['mp4', 'video/x-m4v', 'video', 'MP4 video', 'Apple MP4 video'],
      'dash': ['mp4', 'video/mp4', 'video', 'MP4 video', 'MPEG-DASH video segment'],
      'M4A ': ['m4a', 'audio/mp4', 'audio', 'M4A audio', 'MPEG-4 audio (AAC)'],
      'M4B ': ['m4a', 'audio/mp4', 'audio', 'M4B audiobook', 'MPEG-4 audiobook (AAC)'],
      'M4P ': ['m4a', 'audio/mp4', 'audio', 'M4P audio', 'Protected MPEG-4 audio'],
      'F4V ': ['f4v', 'video/mp4', 'video', 'Adobe F4V video', 'Adobe F4V video (Flash MP4)'],
      '3gp4': ['3gp', 'video/3gpp', 'video', '3GP video', '3GPP mobile video'],
      '3gp5': ['3gp', 'video/3gpp', 'video', '3GP video', '3GPP mobile video'],
      '3gp6': ['3gp', 'video/3gpp', 'video', '3GP video', '3GPP mobile video'],
      '3g2a': ['3gp', 'video/3gpp2', 'video', '3G2 video', '3GPP2 mobile video'],
      'heic': ['heic', 'image/heic', 'image', 'HEIC photo', 'High Efficiency Image Container (HEVC)'],
      'heix': ['heic', 'image/heic', 'image', 'HEIC photo', 'High Efficiency Image Container (HEVC)'],
      'hevc': ['heic', 'image/heic-sequence', 'image', 'HEIC photo series', 'HEIF image sequence (HEVC)'],
      'hevx': ['heic', 'image/heic-sequence', 'image', 'HEIC photo series', 'HEIF image sequence (HEVC)'],
      'mif1': ['heic', 'image/heif', 'image', 'HEIF image', 'High Efficiency Image Format'],
      'msf1': ['heic', 'image/heif-sequence', 'image', 'HEIF image series', 'HEIF image sequence'],
      'avif': ['avif', 'image/avif', 'image', 'AVIF image', 'AV1 Image File Format'],
      'avis': ['avif', 'image/avif-sequence', 'image', 'AVIF image series', 'AVIF image sequence'],
      'avio': ['avif', 'image/avif', 'image', 'AVIF image', 'AVIF image sequence'],
      'crx ': ['cr3', 'image/x-canon-cr3', 'image', 'Canon CR3 photo', 'Canon CR3 camera RAW (ISO BMFF)'],
    };
    const r = table[brand];
    if (!r) return { ext: 'mp4', mime: 'video/mp4', kind: 'video', family: 'ISO media file', desc: 'ISO base media container (brand "' + esc(brand) + '")', evidence: 'ftyp box at byte 4; brand "' + esc(brand) + '"', confidence: 'likely', via: 'magic' };
    return { ext: r[0], mime: r[1], kind: r[2], family: r[3], desc: r[4], evidence: 'ftyp box at byte 4; brand "' + esc(brand) + '"', confidence: 'certain', via: 'magic', sub: { brand: brand.trim() } };
  }

  function mp3Verdict(b) {
    if (at(b, 0, 'ID3') && b.length >= 10) {
      const ver = '2.' + b[3] + '.' + b[4];
      return { ext: 'mp3', mime: 'audio/mpeg', kind: 'audio', family: 'MP3 audio', desc: 'MPEG audio with an ID3v' + ver + ' tag', evidence: 'ID3 tag at byte 0 (ID3v' + ver + ')', confidence: 'certain', via: 'magic', sub: { id3: '2.' + b[3] + '.' + b[4] } };
    }
    if (b.length >= 4 && b[0] === 0xFF && (b[1] & 0xE0) === 0xE0) {
      const layer = (b[1] >> 1) & 3;
      const ver = (b[1] >> 3) & 3;
      const br = (b[2] >> 4) & 15;
      const sr = (b[2] >> 2) & 3;
      if (layer !== 0 && ver !== 1 && br !== 0 && br !== 15 && sr !== 3) {
        const layerName = layer === 1 ? 'Layer III' : layer === 2 ? 'Layer II' : 'Layer I';
        const verName = ver === 3 ? 'MPEG-1' : ver === 2 ? 'MPEG-2' : 'MPEG-2.5';
        return { ext: 'mp3', mime: 'audio/mpeg', kind: 'audio', family: 'MP3 audio', desc: verName + ' ' + layerName + ' audio', evidence: 'MPEG audio frame header ' + hexTail(b, 0, 2) + ' at byte 0 (' + verName + ' ' + layerName + ')', confidence: 'likely', via: 'magic' };
      }
    }
    return null;
  }

  function aacVerdict(b) {
    if (b.length >= 4 && b[0] === 0xFF && (b[1] & 0xF6) === 0xF0) {
      return { ext: 'aac', mime: 'audio/aac', kind: 'audio', family: 'AAC audio', desc: 'AAC audio (ADTS frame)', evidence: 'ADTS frame header ' + hexTail(b, 0, 2) + ' at byte 0', confidence: 'likely', via: 'magic' };
    }
    return null;
  }

  function bmpVerdict(b) {
    if (b.length >= 18 && b[0] === 0x42 && b[1] === 0x4D && b[6] === 0 && b[7] === 0 && b[8] === 0 && b[9] === 0) {
      const dib = u32le(b, 14);
      if ([12, 40, 52, 56, 64, 108, 124].includes(dib)) {
        return { ext: 'bmp', mime: 'image/bmp', kind: 'image', family: 'BMP image', desc: 'Windows bitmap image (' + dib + '-byte header)', evidence: 'BM header at byte 0; DIB header size ' + dib + ' at byte 14', confidence: 'certain', via: 'magic' };
      }
    }
    return null;
  }

  function emfVerdict(b) {
    if (b.length >= 44 && b[0] === 1 && b[1] === 0 && b[2] === 0 && b[3] === 0 && at(b, 40, ' EMF')) {
      return { ext: 'emf', mime: 'image/emf', kind: 'image', family: 'EMF image', desc: 'Windows Enhanced Metafile (vector image)', evidence: 'EMF signature " EMF" at byte 40', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function tsVerdict(b, nameExt) {
    if (b.length >= 377 && b[0] === 0x47 && b[188] === 0x47 && b[376] === 0x47) {
      return { ext: 'ts', mime: 'video/mp2t', kind: 'video', family: 'MPEG transport stream', desc: 'MPEG-2 transport stream (TS)', evidence: 'sync byte 0x47 every 188 bytes at byte 0', confidence: 'likely', via: 'magic' };
    }
    if (b.length >= 389 && b[4] === 0x47 && b[196] === 0x47 && b[388] === 0x47) {
      const mts = canonExt(nameExt) === 'mts';
      return { ext: mts ? 'mts' : 'm2ts', mime: 'video/mp2t', kind: 'video', family: mts ? 'AVCHD video stream (MTS)' : 'Blu-ray video stream (M2TS)', desc: mts ? 'MPEG transport stream with 192-byte packets (AVCHD MTS)' : 'MPEG transport stream with 192-byte packets (M2TS)', evidence: 'sync byte 0x47 every 192 bytes at byte 4' + (mts ? '; name ends in .mts' : ''), confidence: 'likely', via: 'magic' };
    }
    return null;
  }

  function vdiVerdict(b) {
    if (b.length >= 120 && at(b, 64, '<<< Oracle VM VirtualBox Disk Image >>>')) {
      return { ext: 'vdi', mime: 'application/x-virtualbox-vdi', kind: 'disk', family: 'VirtualBox disk image', desc: 'VirtualBox virtual hard disk (VDI)', evidence: '"<<< Oracle VM VirtualBox Disk Image >>>" at byte 64', confidence: 'certain', via: 'magic' };
    }
    if (b.length >= 68 && at(b, 64, '<<< innotek VirtualBox Disk Image >>>')) {
      return { ext: 'vdi', mime: 'application/x-virtualbox-vdi', kind: 'disk', family: 'VirtualBox disk image', desc: 'VirtualBox virtual hard disk (VDI, older)', evidence: '"innotek VirtualBox Disk Image" mark at byte 64', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function iccVerdict(b, nameExt) {
    if (b.length >= 128 && at(b, 36, 'acsp')) {
      const icm = canonExt(nameExt) === 'icm';
      return { ext: icm ? 'icm' : 'icc', mime: 'application/vnd.iccprofile', kind: 'data', family: icm ? 'ICC colour profile (ICM)' : 'ICC colour profile', desc: 'ICC colour profile (' + HashlessSize(b) + ' bytes)', evidence: '"acsp" profile signature at byte 36' + (icm ? '; name ends in .icm' : ''), confidence: 'certain', via: 'magic' };
    }
    return null;
  }
  function HashlessSize(b) { return String(u32be(b, 0)); }

  function bzipVerdict(b) {
    if (b.length >= 4 && b[0] === 0x42 && b[1] === 0x5A && b[2] === 0x68 && b[3] >= 0x31 && b[3] <= 0x39) {
      return { ext: 'bz2', mime: 'application/x-bzip2', kind: 'archive', family: 'Bzip2 archive', desc: 'Bzip2 compressed data', evidence: 'BZh' + String.fromCharCode(b[3]) + ' at byte 0', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function torrentVerdict(b) {
    if (b.length < 20 || b[0] !== 0x64) return null;
    const head = String.fromCharCode.apply(null, b.subarray(0, 32));
    if (/announce/.test(head) && /^\d+:/.test(head.slice(1))) {
      return { ext: 'torrent', mime: 'application/x-bittorrent', kind: 'data', family: 'Torrent file', desc: 'BitTorrent metainfo (bencoded)', evidence: 'bencoded dictionary with "announce" at byte 0', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function tgaVerdict(b) {
    if (b.length >= 26 && at(b, b.length - 18, 'TRUEVISION-XFILE')) {
      return { ext: 'tga', mime: 'image/x-tga', kind: 'image', family: 'TGA image', desc: 'Truevision Targa image (TGA 2.0)', evidence: '"TRUEVISION-XFILE" footer in the last 18 bytes', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function crwVerdict(b) {
    if (b.length >= 16 && b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x1A && b[3] === 0 && b[4] === 0 && b[5] === 0 && at(b, 6, 'HEAPCCDR')) {
      return { ext: 'crw', mime: 'image/x-canon-crw', kind: 'image', family: 'Canon RAW photo (CRW)', desc: 'Canon CRW camera RAW', evidence: 'CIFF header "HEAPCCDR" at byte 6', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  /* TIFF IFD0 tags: DNG and camera Make tell RAW formats apart from plain TIFF. */
  function tiffRawVerdict(b, nameExt) {
    if (b.length < 8) return null;
    const le = b[0] === 0x49;
    const u16 = (o) => (le ? u16le(b, o) : u16be(b, o));
    const u32 = (o) => (le ? u32le(b, o) : u32be(b, o));
    const ifd = u32(4);
    if (ifd < 8 || ifd + 2 > b.length) return null;
    const n = u16(ifd);
    if (n > 512) return null;
    let make = '', dng = false;
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (e + 12 > b.length) break;
      const tag = u16(e);
      if (tag === 0x010F) {
        const count = u32(e + 4);
        const off = u32(e + 8);
        if (count > 0 && count < 64 && off + count <= b.length) {
          for (let k = 0; k < count; k++) { const c = b[off + k]; if (!c) break; make += String.fromCharCode(c); }
        }
      } else if (tag === 0xC612) dng = true;
    }
    const mk = make.toUpperCase();
    const base = { kind: 'image', confidence: 'certain', via: 'magic' };
    if (dng) return Object.assign(base, { ext: 'dng', mime: 'image/x-adobe-dng', family: 'Adobe DNG RAW photo', desc: 'Adobe Digital Negative (DNG) camera RAW', evidence: 'TIFF header with a DNGVersion tag (0xC612)' });
    if (mk.indexOf('PHASE ONE') !== -1) return Object.assign(base, { ext: 'iiq', mime: 'image/x-phaseone-iiq', family: 'Phase One RAW photo', desc: 'Phase One IIQ camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"' });
    if (mk.indexOf('NIKON') !== -1) {
      if (canonExt(nameExt) === 'nrw') return Object.assign(base, { ext: 'nrw', mime: 'image/x-nikon-nrw', family: 'Nikon RAW photo (NRW)', desc: 'Nikon Coolpix NRW camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"; name ends in .nrw' });
      return Object.assign(base, { ext: 'nef', mime: 'image/x-nikon-nef', family: 'Nikon RAW photo', desc: 'Nikon NEF camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"' });
    }
    if (mk.indexOf('PENTAX') !== -1) return Object.assign(base, { ext: 'pef', mime: 'image/x-pentax-pef', family: 'Pentax RAW photo', desc: 'Pentax PEF camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"' });
    if (mk.indexOf('HASSELBLAD') !== -1) {
      if (canonExt(nameExt) === 'fff') return Object.assign(base, { ext: 'fff', mime: 'image/x-hasselblad-fff', family: 'Hasselblad RAW photo (FFF)', desc: 'Hasselblad FFF camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"; name ends in .fff' });
      return Object.assign(base, { ext: '3fr', mime: 'image/x-hasselblad-3fr', family: 'Hasselblad RAW photo', desc: 'Hasselblad 3FR camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"' });
    }
    if (mk.indexOf('EASTMAN KODAK') !== -1) {
      const kne = canonExt(nameExt);
      if (kne === 'kdc') return Object.assign(base, { ext: 'kdc', mime: 'image/x-kodak-kdc', family: 'Kodak RAW photo (KDC)', desc: 'Kodak KDC camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"; name ends in .kdc' });
      if (kne === 'dcr') return Object.assign(base, { ext: 'dcr', mime: 'image/x-kodak-dcr', family: 'Kodak RAW photo (DCR)', desc: 'Kodak DCR camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"; name ends in .dcr' });
    }
    if (mk.indexOf('MAMIYA') !== -1 && canonExt(nameExt) === 'mef') return Object.assign(base, { ext: 'mef', mime: 'image/x-mamiya-mef', family: 'Mamiya RAW photo (MEF)', desc: 'Mamiya MEF camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"; name ends in .mef' });
    if (mk.indexOf('SONY') !== -1) {
      if (canonExt(nameExt) === 'sr2') return Object.assign(base, { ext: 'sr2', mime: 'image/x-sony-sr2', family: 'Sony RAW photo (SR2)', desc: 'Sony SR2 camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"; name ends in .sr2' });
      return Object.assign(base, { ext: 'arw', mime: 'image/x-sony-arw', family: 'Sony RAW photo', desc: 'Sony ARW camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"' });
    }
    if (mk.indexOf('SAMSUNG') !== -1 && canonExt(nameExt) === 'srw') return Object.assign(base, { ext: 'srw', mime: 'image/x-samsung-srw', family: 'Samsung RAW photo (SRW)', desc: 'Samsung SRW camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"; name ends in .srw' });
    if (mk.indexOf('SEIKO EPSON') !== -1 && canonExt(nameExt) === 'erf') return Object.assign(base, { ext: 'erf', mime: 'image/x-epson-erf', family: 'Epson RAW photo (ERF)', desc: 'Epson ERF camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"; name ends in .erf' });
    if (mk.indexOf('LEICA') !== -1 && canonExt(nameExt) === 'rwl') return Object.assign(base, { ext: 'rwl', mime: 'image/x-leica-rwl', family: 'Leica RAW photo (RWL)', desc: 'Leica RWL camera RAW (TIFF based)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"; name ends in .rwl' });
    if (mk.indexOf('MINOLTA') !== -1 && canonExt(nameExt) === 'mrw') return Object.assign(base, { ext: 'mrw', mime: 'image/x-minolta-mrw', family: 'Minolta RAW photo (MRW)', desc: 'Minolta MRW camera RAW (TIFF based header)', evidence: 'TIFF header; Make tag says "' + esc(make.trim()) + '"; name ends in .mrw' });
    return null;
  }

  /* Windows raster font: version word 0x0200 or 0x0300, size field, ASCII copyright. */
  function fntVerdict(b) {
    if (b.length < 118) return null;
    const ver = u16le(b, 0);
    if (ver !== 0x0200 && ver !== 0x0300) return null;
    if (u32le(b, 2) !== b.length) return null;
    for (let i = 6; i < 66; i++) { const c = b[i]; if (c && (c < 0x20 || c > 0x7E)) return null; }
    return { ext: 'fnt', mime: 'application/x-font', kind: 'font', family: 'Windows bitmap font (FNT)', desc: 'Windows raster screen font (FNT)', evidence: 'Windows font header: version 0x' + ver.toString(16).toUpperCase() + ' at byte 0; size field matches the file', confidence: 'likely', via: 'magic' };
  }

  /* Wireless Bitmap: type 0, fixed byte 0, two varint sizes, then exactly ceil(w/8)*h data bytes. */
  function wbmpVerdict(b) {
    if (b.length < 5 || b[0] !== 0 || b[1] !== 0) return null;
    let off = 2;
    const rd = () => {
      let v = 0;
      for (let k = 0; k < 4; k++) {
        if (off >= b.length) return -1;
        const c = b[off++];
        v = (v << 7) | (c & 0x7F);
        if (!(c & 0x80)) return v;
      }
      return -1;
    };
    const w = rd(); if (w < 1 || w > 8192) return null;
    const h = rd(); if (h < 1 || h > 8192) return null;
    if (off + Math.ceil(w / 8) * h !== b.length) return null;
    return { ext: 'wbmp', mime: 'image/vnd.wap.wbmp', kind: 'image', family: 'Wireless Bitmap (WBMP)', desc: 'WAP bitmap image, ' + w + ' x ' + h + ' pixels', evidence: 'WBMP header 00 00 at byte 0; ' + w + ' x ' + h + ' pixels; data length matches the file', confidence: 'likely', via: 'magic' };
  }

  /* dBASE table: version byte, date, header length, record length, 0x0D header end. */
  function dbfVerdict(b) {
    if (b.length < 33) return null;
    const ver = b[0], mo = b[2], day = b[3];
    if (![0x02, 0x03, 0x04, 0x05, 0x30, 0x31, 0x32, 0x43, 0x63, 0x83, 0x8B, 0x8E, 0xCB, 0xF5, 0xFB].includes(ver)) return null;
    if (mo < 1 || mo > 12 || day < 1 || day > 31) return null;
    const hlen = u16le(b, 8), rlen = u16le(b, 10);
    if (hlen < 33 || hlen > b.length || rlen < 1) return null;
    if (b[hlen - 1] !== 0x0D) return null;
    return { ext: 'dbf', mime: 'application/x-dbf', kind: 'data', family: 'dBASE table (DBF)', desc: 'dBASE database table', evidence: 'dBASE header at byte 0: version 0x' + ver.toString(16).toUpperCase() + ', date 20' + String(b[1]).padStart(2, '0') + '-' + String(mo).padStart(2, '0') + '-' + String(day).padStart(2, '0') + '; header ends with 0D at byte ' + (hlen - 1), confidence: 'likely', via: 'magic' };
  }

  /* ZPAQ archive: streams start "7kSt"; journal archives "zPQ" and a level byte (1-9). */
  function zpaqVerdict(b) {
    if (b.length < 8) return null;
    if (at(b, 0, '7kSt')) return { ext: 'zpaq', mime: 'application/x-zpaq', kind: 'archive', family: 'ZPAQ archive', desc: 'ZPAQ compressed archive (stream)', evidence: '"7kSt" at byte 0', confidence: 'certain', via: 'magic' };
    if (at(b, 0, 'zPQ') && b[3] >= 1 && b[3] <= 9) return { ext: 'zpaq', mime: 'application/x-zpaq', kind: 'archive', family: 'ZPAQ archive', desc: 'ZPAQ journal archive, level ' + b[3], evidence: '"zPQ" at byte 0 with level ' + b[3], confidence: 'likely', via: 'magic' };
    return null;
  }

  /* StuffIt archives: "SIT!" is classic SIT; the "StuffIt" headers are StuffIt X (or SIT by name). */
  function sitVerdict(b, nameExt) {
    if (at(b, 0, 'SIT!')) return { ext: 'sit', mime: 'application/x-stuffit', kind: 'archive', family: 'StuffIt archive', desc: 'StuffIt compressed archive (SIT)', evidence: '"SIT!" at byte 0', confidence: 'likely', via: 'magic' };
    if (at(b, 0, 'StuffIt (c)1997-') || at(b, 0, 'StuffIt!')) {
      const sit = canonExt(nameExt) === 'sit';
      return { ext: sit ? 'sit' : 'sitx', mime: sit ? 'application/x-stuffit' : 'application/x-stuffitx', kind: 'archive', family: sit ? 'StuffIt archive' : 'StuffIt X archive', desc: sit ? 'StuffIt compressed archive (SIT)' : 'StuffIt X compressed archive (SITX)', evidence: '"StuffIt" header at byte 0' + (sit ? '; name ends in .sit' : ''), confidence: 'likely', via: 'magic' };
    }
    return null;
  }

  function arcVerdict(b) {
    if (b.length >= 2 && b[0] === 0x1A && b[1] >= 1 && b[1] <= 9) {
      const m = b[1];
      return { ext: 'arc', mime: 'application/x-arc', kind: 'archive', family: 'ARC archive', desc: 'Old ARC compressed archive (method ' + m + ')', evidence: 'ARC header: 1A then method byte ' + m + ' at byte 0', confidence: 'likely', via: 'magic' };
    }
    return null;
  }

  function shpVerdict(b, nameExt) {
    if (b.length >= 32 && at(b, 0, '\x00\x00\x27\x0A') && u32le(b, 28) === 1000) {
      const shx = canonExt(nameExt) === 'shx';
      return { ext: shx ? 'shx' : 'shp', mime: 'application/x-esri-shape', kind: 'data', family: shx ? 'ESRI shape index (SHX)' : 'ESRI Shapefile', desc: shx ? 'ESRI Shapefile index (SHX)' : 'ESRI Shapefile (map vector data)', evidence: '00 00 27 0A at byte 0 and version 1000 at byte 28' + (shx ? '; name ends in .shx' : ''), confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function csoVerdict(b) {
    if (b.length >= 24 && at(b, 0, 'CISO') && u32le(b, 8) === 0x18) {
      return { ext: 'cso', mime: 'application/x-compressed-iso', kind: 'disk', family: 'Compressed ISO image (CSO)', desc: 'Compressed ISO disc image (CSO)', evidence: 'CISO at byte 0 and header size 0x18 at byte 8', confidence: 'likely', via: 'magic' };
    }
    return null;
  }

  function evtVerdict(b) {
    if (b.length >= 8 && at(b, 0, '\x30\x00\x00\x00') && at(b, 4, 'LfLe')) {
      return { ext: 'evt', mime: 'application/x-ms-evt', kind: 'data', family: 'Windows event log (EVT)', desc: 'Classic Windows 2000/XP event log', evidence: '30 00 00 00 and LfLe at byte 4', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function eotVerdict(b) {
    if (b.length >= 36 && u16le(b, 34) === 0x504C) {
      const ver = u32le(b, 8);
      if (ver >= 0x00010000 && ver <= 0x00020002) {
        return { ext: 'eot', mime: 'application/vnd.ms-fontobject', kind: 'font', family: 'EOT font', desc: 'Embedded OpenType font (EOT)', evidence: 'EOT magic 0x504C at byte 34; version 0x' + ver.toString(16).toUpperCase(), confidence: 'certain', via: 'magic' };
      }
    }
    return null;
  }

  function pfbVerdict(b) {
    if (b.length >= 12 && b[0] === 0x80 && b[1] === 0x01 && at(b, 6, '%!')) {
      return { ext: 'pfb', mime: 'application/x-font-type1', kind: 'font', family: 'Type 1 font', desc: 'PostScript Type 1 font (PFB, binary)', evidence: 'PFB segment header 80 01 at byte 0 and "%!" at byte 6', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function pycVerdict(b) {
    if (b.length >= 16 && b[0] >= 0x0B && b[1] === 0x0D && b[2] === 0x0D && b[3] === 0x0A) {
      return { ext: 'pyc', mime: 'application/x-python-code', kind: 'executable', family: 'Python bytecode', desc: 'Compiled Python bytecode (PYC)', evidence: 'Python magic ' + hexTail(b, 0, 4) + ' at byte 0', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function kdbxVerdict(b) {
    if (b.length >= 12 && b[0] === 0x03 && b[1] === 0xD9 && b[2] === 0xA2 && b[3] === 0x9A && b[4] >= 0x65 && b[4] <= 0x67 && b[5] === 0xFB && b[6] === 0x4B && b[7] === 0xB5) {
      return { ext: 'kdbx', mime: 'application/x-keepass2', kind: 'data', family: 'KeePass database', desc: 'KeePass password database (KDBX)', evidence: 'KDBX signature 03 D9 A2 9A at byte 0', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function mdbVerdict(b) {
    if (b.length >= 0x40 && at(b, 0x14, 'Standard Jet DB')) return { ext: 'mdb', mime: 'application/vnd.ms-access', kind: 'data', family: 'Access database (MDB)', desc: 'Microsoft Access database (Jet, MDB)', evidence: '"Standard Jet DB" at byte 20', confidence: 'certain', via: 'magic' };
    if (b.length >= 0x40 && at(b, 0x14, 'Standard ACE DB')) return { ext: 'accdb', mime: 'application/msaccess', kind: 'data', family: 'Access database (ACCDB)', desc: 'Microsoft Access database (ACE, ACCDB)', evidence: '"Standard ACE DB" at byte 20', confidence: 'certain', via: 'magic' };
    return null;
  }

  function dwgVerdict(b) {
    if (b.length >= 6 && at(b, 0, 'AC10') && b[4] >= 0x30 && b[4] <= 0x39 && b[5] >= 0x30 && b[5] <= 0x39) {
      const ver = 'AC10' + String.fromCharCode(b[4], b[5]);
      return { ext: 'dwg', mime: 'image/vnd.dwg', kind: 'model', family: 'AutoCAD drawing (DWG)', desc: 'AutoCAD drawing (' + ver + ')', evidence: 'AutoCAD version mark "' + ver + '" at byte 0', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function s3mVerdict(b) {
    if (b.length >= 48 && b[28] === 0x1A && at(b, 44, 'SCRM')) {
      return { ext: 's3m', mime: 'audio/x-s3m', kind: 'audio', family: 'Scream Tracker module', desc: 'Scream Tracker 3 music module (S3M)', evidence: '"SCRM" at byte 44 and type byte 0x1A at byte 28', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function modVerdict(b) {
    if (b.length < 1084) return null;
    const tag = String.fromCharCode(b[1080], b[1081], b[1082], b[1083]);
    if (/^(M\.K\.|M!K!|FLT[48]|OKTA|OCTA|CD81|FA0[48]|NSMS|[1-9][0-9]?(CHN|CH)|[1-9][0-9]?CN)$/.test(tag)) {
      return { ext: 'mod', mime: 'audio/x-mod', kind: 'audio', family: 'ProTracker music module', desc: 'Music module (MOD) in ProTracker format', evidence: 'module mark "' + esc(tag) + '" at byte 1080', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function threedsVerdict(b) {
    if (b.length >= 20 && b[0] === 0x4D && b[1] === 0x4D) {
      const len = u32le(b, 2), ver = u32le(b, 6);
      if (len === b.length && ver >= 1 && ver <= 5) {
        return { ext: '3ds', mime: 'application/octet-stream', kind: 'model', family: '3D Studio scene', desc: 'Autodesk 3D Studio scene (3DS)', evidence: '4D 4D chunk header at byte 0; length matches the file; version ' + ver, confidence: 'certain', via: 'magic' };
      }
    }
    return null;
  }

  function blendVerdict(b) {
    if (b.length >= 12 && at(b, 0, 'BLENDER') && (b[7] === 0x5F || b[7] === 0x2D || (b[7] >= 0x31 && b[7] <= 0x39))) {
      return { ext: 'blend', mime: 'application/x-blender', kind: 'model', family: 'Blender project', desc: 'Blender scene file', evidence: '"BLENDER" file header at byte 0', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function fbxVerdict(b) {
    if (b.length >= 20 && at(b, 0, 'Kaydara FBX Binary')) {
      return { ext: 'fbx', mime: 'application/octet-stream', kind: 'model', family: 'Autodesk FBX 3D scene', desc: 'Autodesk FBX binary 3D scene', evidence: '"Kaydara FBX Binary" header at byte 0', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function matVerdict(b) {
    if (b.length >= 20 && at(b, 0, 'MATLAB 5.0 MAT-file')) {
      return { ext: 'mat', mime: 'application/x-matlab-data', kind: 'data', family: 'MATLAB data', desc: 'MATLAB MAT-file (level 5)', evidence: '"MATLAB 5.0 MAT-file" header at byte 0', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function mdfVerdict(b, nameExt) {
    if (b.length >= 512 && b[0] === 0x01 && b[1] === 0x0F && b[2] === 0 && b[3] === 0 && b[4] === 0 && b[5] === 0) {
      const ldf = canonExt(nameExt) === 'ldf';
      return { ext: ldf ? 'ldf' : 'mdf', mime: 'application/octet-stream', kind: 'data', family: ldf ? 'SQL Server log' : 'SQL Server database', desc: ldf ? 'Microsoft SQL Server transaction log (LDF)' : 'Microsoft SQL Server database file (MDF)', evidence: 'SQL Server page header 01 0F 00 00 at byte 0' + (ldf ? '; name ends in .ldf' : ''), confidence: 'likely', via: 'magic' };
    }
    return null;
  }

  function asn1Verdict(b, nameExt) {
    const ne = canonExt(nameExt);
    if (!['crt', 'cer', 'der', 'p12', 'pfx'].includes(ne)) return null;
    if (b.length < 12 || b[0] !== 0x30) return null;
    let len = 0, off = 2;
    if (b[1] & 0x80) {
      const n = b[1] & 0x7F;
      if (n < 1 || n > 2 || 2 + n > b.length) return null;
      for (let i = 0; i < n; i++) len = (len << 8) | b[2 + i];
      off = 2 + n;
    } else len = b[1];
    if (len < 8 || len + off > b.length + 8) return null;
    const r = {
      crt: ['X.509 certificate', 'X.509 certificate (DER encoded)', 'application/x-x509-ca-cert'],
      cer: ['X.509 certificate (CER)', 'X.509 certificate (DER encoded)', 'application/pkix-cert'],
      der: ['DER certificate or key', 'ASN.1 DER encoded data (certificate or key)', 'application/x-x509-ca-cert'],
      p12: ['PKCS#12 key store (P12)', 'PKCS#12 key or certificate store', 'application/x-pkcs12'],
      pfx: ['PKCS#12 key store (PFX)', 'PKCS#12 key or certificate store', 'application/x-pkcs12'],
    }[ne];
    return { ext: ne, mime: r[2], kind: 'data', family: r[0], desc: r[1], evidence: 'ASN.1 DER structure (starts with 30 ' + hexTail(b, 1, 1) + ') at byte 0; name ends in .' + ne, confidence: 'likely', via: 'magic' };
  }

  function wpdVerdict(b) {
    if (b.length >= 16 && b[0] === 0xFF && at(b, 1, 'WPC')) {
      return { ext: 'wpd', mime: 'application/vnd.wordperfect', kind: 'document', family: 'WordPerfect document', desc: 'Corel WordPerfect document', evidence: 'FF WPC mark at byte 0', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function lzhVerdict(b, nameExt) {
    if (b.length >= 7 && b[2] === 0x2D && b[3] === 0x6C && b[4] === 0x68 && b[5] >= 0x30 && b[5] <= 0x39 && b[6] === 0x2D) {
      const lha = canonExt(nameExt) === 'lha';
      return { ext: lha ? 'lha' : 'lzh', mime: 'application/x-lzh-compressed', kind: 'archive', family: lha ? 'LHA archive' : 'LHA/LZH archive', desc: 'LHA/LZH compressed archive', evidence: 'LHA method mark "-lh' + String.fromCharCode(b[5]) + '-" at byte 2', confidence: 'certain', via: 'magic' };
    }
    return null;
  }

  function lzmaVerdict(b) {
    if (b.length >= 14 && b[0] === 0x5D && b[1] === 0x00) {
      const dict = u32le(b, 1);
      if (dict >= 4096 && dict <= 0x40000000 && (dict & (dict - 1)) === 0) {
        return { ext: 'lzma', mime: 'application/x-lzma', kind: 'archive', family: 'LZMA archive', desc: 'LZMA compressed data (LZMA_Alone)', evidence: 'LZMA properties byte 0x5D at byte 0 and dictionary size ' + dict + ' at byte 1', confidence: 'likely', via: 'magic' };
      }
    }
    return null;
  }

  function oleVerdict(b, nameExt) {
    if (!(b[0] === 0xD0 && b[1] === 0xCF && b[2] === 0x11 && b[3] === 0xE0 && b[4] === 0xA1 && b[5] === 0xB1 && b[6] === 0x1A && b[7] === 0xE1)) return null;
    const head = b.length > 4194304 ? b.subarray(0, 2097152) : b;
    const tail = b.length > 4194304 ? b.subarray(b.length - 2097152) : b;
    const has = (s) => hasUtf16(head, s) || hasUtf16(tail, s);
    const base = { confidence: 'certain', via: 'magic', sub: { format: 'OLE' } };
    if (has('EncryptedPackage')) return Object.assign(base, { ext: 'ole', mime: 'application/octet-stream', kind: 'data', family: 'Password-locked Office file', desc: 'Encrypted Microsoft Office document (needs its password)', evidence: 'OLE compound file with an "EncryptedPackage" stream', sub: { format: 'OLE', encrypted: true } });
    if (has('WordDocument')) return Object.assign(base, { ext: 'doc', mime: 'application/msword', kind: 'document', family: 'Word 97-2003 document', desc: 'Microsoft Word document (legacy binary)', evidence: 'OLE compound file with a "WordDocument" stream' });
    if (has('Workbook') || has('Book')) return Object.assign(base, { ext: 'xls', mime: 'application/vnd.ms-excel', kind: 'sheet', family: 'Excel 97-2003 spreadsheet', desc: 'Microsoft Excel workbook (legacy binary)', evidence: 'OLE compound file with a "Workbook" or "Book" stream' });
    if (has('PowerPoint Document')) return Object.assign(base, { ext: 'ppt', mime: 'application/vnd.ms-powerpoint', kind: 'slides', family: 'PowerPoint 97-2003 presentation', desc: 'Microsoft PowerPoint presentation (legacy binary)', evidence: 'OLE compound file with a "PowerPoint Document" stream' });
    if ((has('__substg1.0_') || has('__properties_version1.0')) && canonExt(nameExt) === 'oft') return Object.assign(base, { ext: 'oft', mime: 'application/vnd.ms-outlook', kind: 'mail', family: 'Outlook template (OFT)', desc: 'Microsoft Outlook message template (OFT)', evidence: 'OLE compound file with Outlook message streams; name ends in .oft' });
    if (has('__substg1.0_') || has('__properties_version1.0')) return Object.assign(base, { ext: 'msg', mime: 'application/vnd.ms-outlook', kind: 'mail', family: 'Outlook message', desc: 'Microsoft Outlook message (MSG)', evidence: 'OLE compound file with Outlook message streams' });
    if (has('VisioDocument')) {
      const vne = canonExt(nameExt);
      if (vne === 'vss') return Object.assign(base, { ext: 'vss', mime: 'application/vnd.visio', kind: 'document', family: 'Visio stencil (VSS)', desc: 'Microsoft Visio stencil (VSS)', evidence: 'OLE compound file with a "VisioDocument" stream; name ends in .vss' });
      if (vne === 'vst') return Object.assign(base, { ext: 'vst', mime: 'application/vnd.visio', kind: 'document', family: 'Visio template (VST)', desc: 'Microsoft Visio template (VST)', evidence: 'OLE compound file with a "VisioDocument" stream; name ends in .vst' });
      return Object.assign(base, { ext: 'vsd', mime: 'application/vnd.visio', kind: 'document', family: 'Visio drawing', desc: 'Microsoft Visio drawing', evidence: 'OLE compound file with a "VisioDocument" stream' });
    }
    if (has('Quill')) return Object.assign(base, { ext: 'pub', mime: 'application/x-mspublisher', kind: 'document', family: 'Publisher document', desc: 'Microsoft Publisher document', evidence: 'OLE compound file with Publisher streams' });
    if (has('_StringPool') && has('_Tables')) return Object.assign(base, { ext: 'msi', mime: 'application/x-msi', kind: 'executable', family: 'Windows installer (MSI)', desc: 'Microsoft Windows Installer package (MSI)', evidence: 'OLE compound file with the MSI database streams "_StringPool" and "_Tables"' });
    if (has('HWP Document File')) return Object.assign(base, { ext: 'hwp', mime: 'application/x-hwp', kind: 'document', family: 'Hancom Hangul document', desc: 'Hancom Hangul Word Processor document (HWP)', evidence: 'OLE compound file with a "HWP Document File" stream' });
    if (canonExt(nameExt) === 'wps') return Object.assign(base, { ext: 'wps', mime: 'application/vnd.ms-works', kind: 'document', family: 'WPS Writer document', desc: 'WPS Writer or Microsoft Works document', evidence: 'OLE compound file; name ends in .wps', confidence: 'likely' });
    if (canonExt(nameExt) === 'tlb') return Object.assign(base, { ext: 'tlb', mime: 'application/octet-stream', kind: 'data', family: 'OLE type library (TLB)', desc: 'Microsoft OLE type library', evidence: 'OLE header at byte 0; name ends in .tlb' });
    if (canonExt(nameExt) === 'shs') return Object.assign(base, { ext: 'shs', mime: 'application/octet-stream', kind: 'data', family: 'Shell Scrap Object (SHS)', desc: 'Windows Shell Scrap Object (OLE package)', evidence: 'OLE header at byte 0; name ends in .shs' });
    return Object.assign(base, { ext: 'ole', mime: 'application/x-ole-storage', kind: 'data', family: 'OLE compound file', desc: 'Microsoft compound document (may hold DOC, XLS, PPT, MSI or MSG data)', evidence: 'D0 CF 11 E0 A1 B1 1A E1 OLE header at byte 0' });
  }

  /* ZIP: pick the real kind from the entry names. */
  function zipVerdict(names, nameExt) {
    const base = { kind: 'archive', confidence: 'certain', via: 'magic' };
    const list = (names || []).map((n) => String(n).replace(/\\/g, '/'));
    const has = (n) => list.includes(n);
    const ends = (s) => list.some((n) => n.endsWith(s));
    const ev = 'ZIP structure (PK at byte 0)';
    if (has('word/document.xml')) return Object.assign(base, { ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'document', family: 'Word document (.docx)', desc: 'Microsoft Word Open XML document', evidence: ev + '; holds word/document.xml' });
    if (has('xl/workbook.xml')) return Object.assign(base, { ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind: 'sheet', family: 'Excel spreadsheet (.xlsx)', desc: 'Microsoft Excel Open XML workbook', evidence: ev + '; holds xl/workbook.xml' });
    if (has('xl/workbook.bin')) return Object.assign(base, { ext: 'xlsb', mime: 'application/vnd.ms-excel.sheet.binary.macroEnabled.12', kind: 'sheet', family: 'Excel binary workbook (XLSB)', desc: 'Microsoft Excel binary workbook', evidence: ev + '; holds xl/workbook.bin' });
    if (has('BundleConfig.pb') && ends('AndroidManifest.xml')) return Object.assign(base, { ext: 'aab', mime: 'application/octet-stream', kind: 'archive', family: 'Android App Bundle (AAB)', desc: 'Android App Bundle (publishing format)', evidence: ev + '; holds BundleConfig.pb and AndroidManifest.xml' });
    if (has('AppxMetadata/AppxBundleManifest.xml')) return Object.assign(base, { ext: 'appxbundle', mime: 'application/vnd.ms.appx.bundle', kind: 'archive', family: 'Windows app bundle (APPXBUNDLE)', desc: 'Windows app bundle package', evidence: ev + '; holds AppxMetadata/AppxBundleManifest.xml' });
    if (has('ppt/presentation.xml')) return Object.assign(base, { ext: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', kind: 'slides', family: 'PowerPoint presentation (.pptx)', desc: 'Microsoft PowerPoint Open XML presentation', evidence: ev + '; holds ppt/presentation.xml' });
    if (has('Index/CalculationEngine.iwa')) return Object.assign(base, { ext: 'numbers', mime: 'application/vnd.apple.numbers', kind: 'sheet', family: 'Apple Numbers spreadsheet (ZIP package)', desc: 'Apple Numbers spreadsheet (ZIP package)', evidence: ev + '; holds Index/CalculationEngine.iwa' });
    if (has('Index/Presentation.iwa') || has('Index/Slide.iwa')) return Object.assign(base, { ext: 'key', mime: 'application/vnd.apple.keynote', kind: 'slides', family: 'Apple Keynote presentation (ZIP package)', desc: 'Apple Keynote presentation (ZIP package)', evidence: ev + '; holds ' + (has('Index/Presentation.iwa') ? 'Index/Presentation.iwa' : 'Index/Slide.iwa') });
    if (has('Index/Document.iwa')) return Object.assign(base, { ext: 'pages', mime: 'application/vnd.apple.pages', kind: 'document', family: 'Apple Pages document (ZIP package)', desc: 'Apple Pages document (ZIP package)', evidence: ev + '; holds Index/Document.iwa' });
    if (has('META-INF/container.xml') && (ends('.opf') || nameExt === 'epub' || nameExt === 'ibooks')) {
      const ib = canonExt(nameExt) === 'ibooks';
      return Object.assign(base, { ext: ib ? 'ibooks' : 'epub', mime: 'application/epub+zip', kind: 'ebook', family: ib ? 'Apple iBooks ebook' : 'EPUB ebook', desc: ib ? 'Apple iBooks ebook (EPUB package)' : 'EPUB electronic book', evidence: ev + '; holds META-INF/container.xml' + (ib ? '; name ends in .ibooks' : '') });
    }
    if (has('content.xml') && has('META-INF/manifest.xml')) {
      const mimeOf = { odt: ['application/vnd.oasis.opendocument.text', 'document', 'OpenDocument text (.odt)', 'OpenDocument text document'], ods: ['application/vnd.oasis.opendocument.spreadsheet', 'sheet', 'OpenDocument spreadsheet (.ods)', 'OpenDocument spreadsheet'], odp: ['application/vnd.oasis.opendocument.presentation', 'slides', 'OpenDocument presentation (.odp)', 'OpenDocument presentation'], odg: ['application/vnd.oasis.opendocument.graphics', 'image', 'OpenDocument drawing (.odg)', 'OpenDocument drawing'] }[canonExt(nameExt)];
      if (mimeOf) return Object.assign(base, { ext: canonExt(nameExt), mime: mimeOf[0], kind: mimeOf[1], family: mimeOf[2], desc: mimeOf[3], evidence: ev + '; OpenDocument content.xml and manifest' });
    }
    if (has('maindoc.xml') && (list.some((n) => /^layers\//.test(n)) || /mergedimage\.png$/i.test(list.join(' ')) || has('mimetype'))) return Object.assign(base, { ext: 'kra', mime: 'application/x-krita', kind: 'image', family: 'Krita document (ZIP package)', desc: 'Krita painting document (ZIP package)', evidence: ev + '; holds maindoc.xml and Krita layer data' });
    if (has('stack.xml') && (list.some((n) => /^data\//.test(n)) || has('mimetype'))) return Object.assign(base, { ext: 'ora', mime: 'image/openraster', kind: 'image', family: 'OpenRaster image (ZIP package)', desc: 'OpenRaster layered image (ZIP package)', evidence: ev + '; holds stack.xml and layer data' });
    if (has('AppxManifest.xml')) {
      const msix = canonExt(nameExt) === 'msix';
      return Object.assign(base, { ext: msix ? 'msix' : 'appx', mime: 'application/vnd.ms-appx', family: msix ? 'Windows app package (MSIX)' : 'Windows app package (APPX)', desc: msix ? 'Windows app package (MSIX)' : 'Windows app package (APPX)', evidence: ev + '; holds AppxManifest.xml' });
    }
    if (list.some((n) => /\.(usdc|usda|usd)$/i.test(n))) return Object.assign(base, { ext: 'usdz', mime: 'model/vnd.usdz+zip', kind: 'model', family: 'USDZ AR model', desc: 'Universal Scene Description package (USDZ)', evidence: ev + '; holds a USD scene' });
    if (ends('3D/3dmodel.model')) return Object.assign(base, { ext: '3mf', mime: 'model/3mf', kind: 'model', family: '3MF 3D print model', desc: '3D Manufacturing Format model (3MF)', evidence: ev + '; holds 3D/3dmodel.model' });
    if (list.some((n) => /^Payload\/[^/]+\.app\//i.test(n))) return Object.assign(base, { ext: 'ipa', mime: 'application/octet-stream', kind: 'archive', family: 'iOS app package', desc: 'Apple iOS application package (IPA)', evidence: ev + '; holds Payload/<name>.app/' });
    if (ends('.nuspec')) return Object.assign(base, { ext: 'nupkg', mime: 'application/zip', kind: 'archive', family: 'NuGet package', desc: 'NuGet package (ZIP with a .nuspec file)', evidence: ev + '; holds a .nuspec file' });
    if (has('extension.vsixmanifest')) return Object.assign(base, { ext: 'vsix', mime: 'application/vsix', kind: 'archive', family: 'Visual Studio extension', desc: 'Visual Studio extension package (VSIX)', evidence: ev + '; holds extension.vsixmanifest' });
    if (list.some((n) => /\.dist-info\/(WHEEL|METADATA)$/i.test(n))) return Object.assign(base, { ext: 'whl', mime: 'application/zip', kind: 'archive', family: 'Python wheel', desc: 'Python wheel package (WHL)', evidence: ev + '; holds a .dist-info package' });
    if (list.some((n) => /^EGG-INFO\//i.test(n))) return Object.assign(base, { ext: 'egg', mime: 'application/zip', kind: 'archive', family: 'Python egg', desc: 'Python egg package (EGG)', evidence: ev + '; holds EGG-INFO/' });
    if (has('install.rdf')) return Object.assign(base, { ext: 'xpi', mime: 'application/x-xpinstall', kind: 'archive', family: 'Firefox add-on package', desc: 'Firefox add-on package (XPI)', evidence: ev + '; holds install.rdf' });
    if (has('AndroidManifest.xml')) {
      if (has('classes.jar') || has('R.txt') || list.some((n) => /^res\//.test(n))) return Object.assign(base, { ext: 'aar', mime: 'application/zip', kind: 'archive', family: 'Android library archive', desc: 'Android library archive (AAR)', evidence: ev + '; holds AndroidManifest.xml with classes.jar or resources' });
      return Object.assign(base, { ext: 'apk', mime: 'application/vnd.android.package-archive', kind: 'archive', family: 'Android app package', desc: 'Android application package (APK)', evidence: ev + '; holds AndroidManifest.xml' });
    }
    if (has('META-INF/MANIFEST.MF')) {
      if (ends('.class')) return Object.assign(base, { ext: 'jar', mime: 'application/java-archive', kind: 'archive', family: 'Java archive', desc: 'Java archive (JAR) with class files', evidence: ev + '; holds META-INF/MANIFEST.MF and class files' });
      if (ends('AndroidManifest.xml')) return Object.assign(base, { ext: 'apk', mime: 'application/vnd.android.package-archive', kind: 'archive', family: 'Android app package', desc: 'Android application package (APK)', evidence: ev + '; holds AndroidManifest.xml' });
      return Object.assign(base, { ext: 'jar', mime: 'application/java-archive', kind: 'archive', family: 'Java archive (ZIP)', desc: 'ZIP archive with a Java manifest', evidence: ev + '; holds META-INF/MANIFEST.MF' });
    }
    if (has('FixedDocumentSequence.fdseq') || has('FixedDocSeq.fdseq') || (has('[Content_Types].xml') && ends('.fpage'))) return Object.assign(base, { ext: 'xps', mime: 'application/oxps', kind: 'document', family: 'XPS document', desc: 'XML Paper Specification document', evidence: ev + '; holds XPS fixed-page parts' });
    if (list.some((n) => /\.kml$/i.test(n))) return Object.assign(base, { ext: 'kmz', mime: 'application/vnd.google-earth.kmz', kind: 'archive', family: 'KMZ map archive', desc: 'Compressed Keyhole Markup Language map (KMZ)', evidence: ev + '; holds a .kml file' });
    const imgs = list.filter((n) => !n.endsWith('/') && /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(n));
    const files = list.filter((n) => !n.endsWith('/'));
    if ((canonExt(nameExt) === 'cbz' || (imgs.length >= 3 && imgs.length >= files.length * 0.8)) && imgs.length) {
      return Object.assign(base, { ext: 'cbz', mime: 'application/vnd.comicbook+zip', kind: 'comic', family: 'Comic book archive (.cbz)', desc: 'Comic book pages in a ZIP archive', evidence: ev + '; ' + imgs.length + ' page images' });
    }
    return Object.assign(base, { ext: 'zip', mime: 'application/zip', family: 'ZIP archive', desc: 'ZIP compressed archive', evidence: ev + (files.length ? '; ' + files.length + ' file' + (files.length === 1 ? '' : 's') : '') });
  }

  /* ---------- content sniffing for text ---------- */
  function textSubtype(text, nameExt, bytesLen) {
    const t = text.replace(/^\uFEFF/, '');
    const head = t.slice(0, 2048);
    const low = head.toLowerCase();
    const trimmed = t.replace(/^\s+/, '');
    const tlow = trimmed.slice(0, 64).toLowerCase();
    const ev = 'Readable ' + 'text';
    // SVG
    if (/<svg[\s>]/i.test(t.slice(0, 4096)) && (tlow.startsWith('<svg') || tlow.startsWith('<?xml') || tlow.startsWith('<!--') || tlow.startsWith('<!doctype svg'))) {
      return { ext: 'svg', mime: 'image/svg+xml', kind: 'image', family: 'SVG image', desc: 'Scalable Vector Graphics image', evidence: 'XML text with an <svg> root element', via: 'content', confidence: 'certain' };
    }
    // Clear text headers for pictures, 3D models, fonts, data and saved web pages
    const nl = t.slice(0, 8192).split(/\r?\n/);
    if (/^\(This file must be converted with BinHex 4\.0\)/.test(t)) return { ext: 'hqx', mime: 'application/mac-binhex40', kind: 'archive', family: 'BinHex archive (HQX)', desc: 'Mac binary file as BinHex 4.0 text', evidence: 'Text starting with the BinHex 4.0 line', via: 'content', confidence: 'certain' };
    if (/^PuTTY-User-Key-File-\d+:/.test(trimmed)) return { ext: 'ppk', mime: 'application/x-putty-private-key', kind: 'text', family: 'PuTTY private key', desc: 'PuTTY SSH private key', evidence: 'Text starting with PuTTY-User-Key-File-', via: 'content', confidence: 'certain' };
    if (trimmed.startsWith('[Desktop Entry]')) return { ext: 'desktop', mime: 'application/x-desktop', kind: 'text', family: 'Desktop entry', desc: 'Linux desktop entry', evidence: 'Text starting with [Desktop Entry]', via: 'content', confidence: 'certain' };
    if (trimmed.startsWith('[InternetShortcut]')) return { ext: 'url', mime: 'text/plain', kind: 'text', family: 'Internet shortcut (URL)', desc: 'Windows Internet shortcut', evidence: 'Text starting with [InternetShortcut]', via: 'content', confidence: 'certain' };
    if (/^TY\s{2}-\s/m.test(t.slice(0, 4096)) && /^ER\s{2}-/m.test(t)) return { ext: 'ris', mime: 'application/x-research-info-systems', kind: 'text', family: 'RIS bibliography', desc: 'Research Information Systems citation list', evidence: 'Text with TY  - and ER  - lines', via: 'content', confidence: 'certain' };
    if (/^!Type:/m.test(t.slice(0, 1024)) && /^\^/m.test(t.slice(0, 8192))) return { ext: 'qif', mime: 'application/x-qif', kind: 'text', family: 'Quicken Interchange Format (QIF)', desc: 'Quicken finance data exchange', evidence: 'Text with !Type: and ^ record end lines', via: 'content', confidence: 'certain' };
    if (/^OFXHEADER:\d+/.test(t)) return { ext: 'ofx', mime: 'application/x-ofx', kind: 'text', family: 'Open Financial Exchange (OFX)', desc: 'OFX finance data (SGML)', evidence: 'Text starting with OFXHEADER:', via: 'content', confidence: 'certain' };
    if (/^\s*FILE\s+".+"\s+\S+/m.test(t.slice(0, 8192)) && /^\s*TRACK\s+\d+\s+(AUDIO|MODE\d\/\d+)/m.test(t.slice(0, 8192))) return { ext: 'cue', mime: 'text/plain', kind: 'text', family: 'CUE sheet (disc image list)', desc: 'Disc image track list (CUE)', evidence: 'Text with FILE and TRACK lines (CUE sheet)', via: 'content', confidence: 'certain' };
    if (/^@\S+\r?\n[ACGTNacgtn.]+\r?\n\+/.test(t.slice(0, 512))) return { ext: 'fastq', mime: 'text/x-fastq', kind: 'text', family: 'FASTQ sequence reads', desc: 'DNA sequence reads with quality scores (FASTQ)', evidence: 'Text with @ name, sequence and + lines (FASTQ)', via: 'content', confidence: 'certain' };
    if (/^>[^\r\n]+/.test(t.slice(0, 512))) {
      const sl = t.slice(0, 2000).split(/\r?\n/).slice(1).filter((l) => l.trim() !== '');
      if (sl.length && sl.every((l) => /^[A-Za-z*\-]+$/.test(l.trim()))) return { ext: 'fasta', mime: 'text/x-fasta', kind: 'text', family: 'FASTA sequence data', desc: 'DNA or protein sequences (FASTA)', evidence: 'Text with a > header line and sequence lines (FASTA)', via: 'content', confidence: 'likely' };
    }
    if (/^\s*\d+\s+\d+\s+\d+.*V2000\s*$/m.test(t.slice(0, 1024))) return { ext: 'mol', mime: 'chemical/x-mdl-molfile', kind: 'text', family: 'MDL Molfile (chemistry)', desc: 'Chemical structure in a Molfile (V2000)', evidence: 'Text with a V2000 counts line (Molfile)', via: 'content', confidence: 'likely' };
    if (/^WARC\/\d+\.\d+\r?\n/.test(t)) return { ext: 'warc', mime: 'application/warc', kind: 'text', family: 'WARC web archive', desc: 'Web ARChive file', evidence: 'Text starting with WARC/ and a version number', via: 'content', confidence: 'certain' };
    if (/^HEADER RECORD\*{7}LIBRARY HEADER RECORD/.test(t)) return { ext: 'xpt', mime: 'application/x-sas-xport', kind: 'text', family: 'SAS transport data (XPORT)', desc: 'SAS XPORT transport data file', evidence: 'Text starting with the SAS XPORT library header record', via: 'content', confidence: 'certain' };
    if (trimmed.startsWith('[CloneCD]')) return { ext: 'ccd', mime: 'application/x-clonecd', kind: 'text', family: 'CloneCD control file', desc: 'CloneCD disc image description', evidence: 'Text starting with [CloneCD]', via: 'content', confidence: 'certain' };
    if (/^# VobSub index file/.test(trimmed)) return { ext: 'idx', mime: 'text/plain', kind: 'text', family: 'VobSub subtitle index', desc: 'VobSub subtitle index (IDX)', evidence: 'Text starting with # VobSub index file', via: 'content', confidence: 'certain' };
    if (trimmed.startsWith('//') && t.slice(0, 200).indexOf('<mdb:mork:z') !== -1) return { ext: 'mab', mime: 'application/x-mork', kind: 'text', family: 'Mozilla address book (MAB)', desc: 'Mozilla Mork address book', evidence: 'Text starting with a Mork comment (<mdb:mork:z)', via: 'content', confidence: 'certain' };
    if (trimmed.startsWith('MEDIA DESCRIPTOR')) return { ext: 'mds', mime: 'application/x-mds', kind: 'text', family: 'Alcohol disc description (MDS)', desc: 'Alcohol 120% disc image descriptor (MDS)', evidence: 'Text starting with MEDIA DESCRIPTOR', via: 'content', confidence: 'certain' };
    if (/^<asx\b/i.test(trimmed)) return { ext: 'asx', mime: 'video/x-ms-asf', kind: 'text', family: 'ASX playlist', desc: 'Advanced Stream Redirector playlist (ASX)', evidence: 'XML text with an <asx> root element', via: 'content', confidence: 'likely' };
    if (canonExt(nameExt) === 'inf' && /^\[Version\]/i.test(trimmed)) return { ext: 'inf', mime: 'text/plain', kind: 'text', family: 'Setup information (INF)', desc: 'Windows setup information file (INF)', evidence: 'Text starting with [Version]; name ends in .inf', via: 'content', confidence: 'likely' };
    if (/^#\?(RADIANCE|RGBE)/.test(t)) return { ext: 'hdr', mime: 'image/vnd.radiance', kind: 'image', family: 'Radiance HDR image', desc: 'Radiance high dynamic range image (HDR)', evidence: 'Text header starting with #?RADIANCE or #?RGBE', via: 'content', confidence: 'certain' };
    if (/^\/\* XPM \*\//.test(t)) return { ext: 'xpm', mime: 'image/x-xpixmap', kind: 'image', family: 'XPM image', desc: 'X PixMap image (XPM)', evidence: 'Text starting with /* XPM */', via: 'content', confidence: 'certain' };
    if (/^#define\s+\w+_width\s+\d+/.test(t) && /#define\s+\w+_height\s+\d+/.test(t.slice(0, 2048))) return { ext: 'xbm', mime: 'image/x-xbitmap', kind: 'image', family: 'XBM image', desc: 'X BitMap image (XBM)', evidence: 'Text with #define <name>_width and <name>_height', via: 'content', confidence: 'certain' };
    if (/^#VRML V\d/.test(t)) {
      const wrl = canonExt(nameExt) === 'wrl';
      return { ext: wrl ? 'wrl' : 'vrml', mime: 'model/vrml', kind: 'model', family: 'VRML scene', desc: 'Virtual Reality Modeling Language scene', evidence: 'Text starting with #VRML V', via: 'content', confidence: 'certain' };
    }
    if (/^#usda \d+\.\d+/.test(t)) return { ext: 'usd', mime: 'model/vnd.usd', kind: 'model', family: 'Universal Scene Description', desc: 'Universal Scene Description (USDA, text)', evidence: 'Text starting with #usda', via: 'content', confidence: 'certain' };
    if (/^ply\r?\n/.test(t) && /^format (ascii|binary_little_endian|binary_big_endian)\b/m.test(t.slice(0, 1024)) && /^element /m.test(t.slice(0, 1024))) return { ext: 'ply', mime: 'model/ply', kind: 'model', family: 'PLY 3D model', desc: 'Polygon File Format 3D model (PLY)', evidence: 'Text starting with "ply" and a PLY format header', via: 'content', confidence: 'certain' };
    if (t.indexOf('ISO-10303-21;') === 0) {
      if (/FILE_SCHEMA\s*\(\s*\(\s*'IFC/i.test(t.slice(0, 4096)) || canonExt(nameExt) === 'ifc') return { ext: 'ifc', mime: 'model/ifc', kind: 'model', family: 'IFC building model (BIM)', desc: 'Industry Foundation Classes building model (STEP text)', evidence: 'Text starting with ISO-10303-21; and an IFC schema (or the .ifc name)', via: 'content', confidence: 'certain' };
      const stp = canonExt(nameExt) === 'stp';
      return { ext: stp ? 'stp' : 'step', mime: 'model/step', kind: 'model', family: 'STEP CAD model', desc: 'STEP CAD model in clear text (ISO 10303-21)', evidence: 'Text starting with ISO-10303-21;', via: 'content', confidence: 'certain' };
    }
    if (nl.length >= 2 && nl[0].length >= 73 && nl[0][72] === 'S' && nl.some((l) => l.length >= 73 && l[72] === 'G')) {
      const iges = canonExt(nameExt) === 'iges';
      return { ext: iges ? 'iges' : 'igs', mime: 'model/iges', kind: 'model', family: 'IGES CAD model', desc: 'IGES CAD model in clear text', evidence: 'Text with 80-column IGES lines (section letters S and G in column 73)', via: 'content', confidence: 'certain' };
    }
    if (/^\s*0\s*\r?\nSECTION\s*\r?\n/.test(t) && /\b(HEADER|ENTITIES|AC10\d\d)\b/.test(t.slice(0, 4096))) return { ext: 'dxf', mime: 'image/vnd.dxf', kind: 'model', family: 'DXF drawing', desc: 'AutoCAD drawing exchange file (DXF)', evidence: 'Text with DXF group lines "0 / SECTION"', via: 'content', confidence: 'certain' };
    const vLines = nl.filter((l) => /^v\s+-?\d/.test(l)).length, fLines = nl.filter((l) => /^f\s+\S/.test(l)).length;
    if (vLines >= 3 && fLines >= 1) return { ext: 'obj', mime: 'model/obj', kind: 'model', family: 'Wavefront OBJ 3D model', desc: 'Wavefront OBJ 3D model (clear text)', evidence: 'Text with ' + vLines + ' "v" vertex lines and ' + fLines + ' "f" face lines', via: 'content', confidence: 'certain' };
    if (/^solid\b/i.test(trimmed) && /facet\s+normal/i.test(t.slice(0, 2048)) && /endsolid/i.test(t)) return { ext: 'stl', mime: 'model/stl', kind: 'model', family: 'STL 3D model', desc: 'STL 3D model (ASCII)', evidence: 'Text with solid, facet normal and endsolid (ASCII STL)', via: 'content', confidence: 'certain' };
    if (t.slice(0, 64).indexOf('; FBX') !== -1 || /FBXHeaderExtension/.test(t.slice(0, 512))) return { ext: 'fbx', mime: 'application/octet-stream', kind: 'model', family: 'Autodesk FBX 3D scene', desc: 'Autodesk FBX 3D scene (ASCII)', evidence: 'Text with an FBX header or FBXHeaderExtension', via: 'content', confidence: 'certain' };
    if (/^SIMPLE\s*=\s*T/.test(t) && /^BITPIX\s*=/m.test(t.slice(0, 1024))) return { ext: 'fits', mime: 'application/fits', kind: 'data', family: 'FITS astronomy data', desc: 'Flexible Image Transport System data (FITS)', evidence: 'Text cards starting with SIMPLE = T and BITPIX', via: 'content', confidence: 'certain' };
    if (/^StartFontMetrics\s/.test(t)) return { ext: 'afm', mime: 'text/plain', kind: 'font', family: 'Type 1 font metrics (AFM)', desc: 'Adobe Font Metrics file (AFM)', evidence: 'Text starting with StartFontMetrics', via: 'content', confidence: 'certain' };
    if (/^STARTFONT\s/.test(t)) return { ext: 'bdf', mime: 'application/x-font-bdf', kind: 'font', family: 'BDF bitmap font', desc: 'Glyph Bitmap Distribution Format font (BDF)', evidence: 'Text starting with STARTFONT', via: 'content', confidence: 'certain' };
    if (/^SplineFontDB:/.test(t)) return { ext: 'sfd', mime: 'application/x-font', kind: 'font', family: 'FontForge source', desc: 'FontForge Spline Font Database source (SFD)', evidence: 'Text starting with SplineFontDB:', via: 'content', confidence: 'certain' };
    if (/^dn:\s*\S/m.test(t.slice(0, 1024)) && /^(objectClass|changetype):/im.test(t.slice(0, 4096))) return { ext: 'ldif', mime: 'text/x-ldif', kind: 'text', family: 'LDIF directory data', desc: 'LDAP Data Interchange Format file (LDIF)', evidence: 'Text with dn: and objectClass: lines', via: 'content', confidence: 'certain' };
    if (/^mime-version:\s*1\.0/im.test(head) && (/^content-location:\s*\S/im.test(t.slice(0, 8192)) || /^snapshot-content-location:\s*\S/im.test(t.slice(0, 8192)))) {
      const mhtml = canonExt(nameExt) === 'mhtml';
      return { ext: mhtml ? 'mhtml' : 'mht', mime: 'multipart/related', kind: 'document', family: 'MIME HTML web page (' + (mhtml ? 'MHTML' : 'MHT') + ')', desc: 'Web page saved as a MIME HTML archive', evidence: 'MIME headers with Content-Location (saved web page)', via: 'content', confidence: 'certain' };
    }
    if (/config\.version\s*=/.test(head) && /virtualHW\.version\s*=/.test(t.slice(0, 4096))) return { ext: 'vmx', mime: 'text/plain', kind: 'disk', family: 'VMware virtual machine settings', desc: 'VMware virtual machine configuration (VMX)', evidence: 'Text with config.version and virtualHW.version settings', via: 'content', confidence: 'certain' };
    // JSON
    if (trimmed && (trimmed[0] === '{' || trimmed[0] === '[' || trimmed[0] === '"')) {
      let parsed = null;
      if (bytesLen <= 4194304) { try { parsed = JSON.parse(t); } catch (e) { parsed = null; } }
      if (parsed !== null || nameExt === 'json' || nameExt === 'jsonl' || nameExt === 'ndjson' || nameExt === 'geojson' || nameExt === 'jsonld' || nameExt === 'ipynb' || nameExt === 'webmanifest') {
        if (parsed && parsed.asset && parsed.asset.version && (parsed.meshes || parsed.nodes || parsed.scenes || parsed.buffers || parsed.accessors)) {
          return { ext: 'gltf', mime: 'model/gltf+json', kind: 'model', family: 'glTF 3D model (JSON)', desc: 'glTF 3D scene in JSON', evidence: 'JSON text with asset.version and glTF data', via: 'content', confidence: 'certain' };
        }
        const linesName = nameExt === 'jsonl' || nameExt === 'ndjson';
        return { ext: nameExt === 'geojson' ? 'geojson' : nameExt === 'jsonld' ? 'jsonld' : nameExt === 'ipynb' ? 'ipynb' : nameExt === 'webmanifest' ? 'webmanifest' : linesName ? nameExt : 'json', mime: linesName ? 'application/x-ndjson' : nameExt === 'webmanifest' ? 'application/manifest+json' : nameExt === 'jsonld' ? 'application/ld+json' : 'application/json', kind: 'text', family: linesName ? 'JSON lines' : nameExt === 'geojson' ? 'GeoJSON data' : nameExt === 'jsonld' ? 'JSON-LD data' : nameExt === 'ipynb' ? 'Jupyter notebook' : nameExt === 'webmanifest' ? 'Web app manifest' : 'JSON data', desc: (linesName ? 'One JSON value per line' : 'JSON data') + (parsed !== null ? ' (parses cleanly)' : nameExt === 'json' ? ' (looks like JSON, but does not parse)' : ''), evidence: parsed !== null ? 'JSON text that parses without error' : 'Text that starts like JSON', via: 'content', confidence: parsed !== null ? 'certain' : 'likely' };
      }
    }
    // ASP / ASPX / JSP server pages
    if (t.slice(0, 8192).indexOf('<%') !== -1) {
      const ne0 = canonExt(nameExt);
      const seg = t.slice(0, 8192);
      const aspxHint = /<%@\s*(Page|Master|Control|Application|WebHandler|WebService|Implements)\b/i.test(head) || /runat\s*=\s*["']?server/i.test(head);
      const aspHint = /<%@\s*Language\s*=/i.test(head) || /\b(Response|Request|Session|Application|Server)\.\w+/i.test(head);
      const jspHint = /<%@\s*taglib\b/i.test(head) || /<jsp:/i.test(seg) || (ne0 === 'jsp' && !aspHint) || (/<%@\s*page\b/i.test(head) && /\bjava\b/i.test(seg));
      if (jspHint) {
        return { ext: 'jsp', mime: 'text/x-jsp', kind: 'code', family: 'JavaServer Pages (JSP)', desc: 'JavaServer Pages (JSP) template', evidence: 'Text with <% server code and a JSP directive, a <jsp: tag or the .jsp name', via: 'content', confidence: 'certain' };
      }
      if (aspxHint || (ne0 === 'aspx' && !aspHint)) {
        return { ext: 'aspx', mime: 'application/x-aspx', kind: 'code', family: 'ASP.NET page (ASPX)', desc: 'Active Server Page Extended (ASP.NET)', evidence: 'Text with <% server code' + (aspxHint ? ' and an ASP.NET directive or runat="server"' : '; name ends in .aspx'), via: 'content', confidence: aspxHint ? 'certain' : 'likely' };
      }
      if (aspHint || ne0 === 'asp') {
        return { ext: 'asp', mime: 'application/x-asp', kind: 'code', family: 'Active Server Page (ASP)', desc: 'Active Server Page (classic ASP)', evidence: 'Text with <% server code' + (aspHint ? ' and an ASP directive or a Response/Request call' : '; name ends in .asp'), via: 'content', confidence: aspHint ? 'certain' : 'likely' };
      }
    }
    // HTML
    if (tlow.startsWith('<!doctype html') || tlow.startsWith('<html') || tlow.startsWith('<head') || tlow.startsWith('<body') || (low.includes('<html') && low.includes('</html'))) {
      return { ext: 'html', mime: 'text/html', kind: 'text', family: 'HTML page', desc: 'HyperText Markup Language page', evidence: 'Text with HTML tags and an <html> page', via: 'content', confidence: 'certain' };
    }
    // XML
    if (tlow.startsWith('<?xml') || (/^<[a-z_][\w:.-]*(\s[^>]*)?>/i.test(trimmed) && /<\/[a-z_][\w:.-]*>/i.test(t.slice(-2048)))) {
      const rm = /^(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE[^>]*>\s*)?<([A-Za-z_][\w:.-]*)/i.exec(trimmed);
      const root = rm ? rm[1].toLowerCase() : '';
      const local = root.split(':').pop();
      const open = trimmed.slice(0, 1024).toLowerCase();
      const xb = { mime: 'application/xml', kind: 'text', via: 'content', confidence: 'certain' };
      if (local === 'rss') return Object.assign({}, xb, { ext: 'rss', mime: 'application/rss+xml', family: 'RSS feed (XML)', desc: 'RSS web feed in XML', evidence: 'XML text with an <rss> root element' });
      if (local === 'rdf') return Object.assign({}, xb, { ext: 'rss', mime: 'application/rss+xml', family: 'RSS feed (XML)', desc: 'RSS 1.0 web feed in RDF/XML', evidence: 'XML text with an <rdf:RDF> root element (RSS 1.0)' });
      if (local === 'feed') return Object.assign({}, xb, { ext: 'atom', mime: 'application/atom+xml', family: 'Atom feed (XML)', desc: 'Atom web feed in XML', evidence: 'XML text with a <feed> root element' });
      if (local === 'ofx') return Object.assign({}, xb, { ext: 'ofx', mime: 'application/x-ofx', family: 'Open Financial Exchange (OFX)', desc: 'OFX finance data in XML', evidence: 'XML text with an <OFX> root element' });
      if (local === 'opml') return Object.assign({}, xb, { ext: 'opml', mime: 'text/x-opml', family: 'OPML outline (XML)', desc: 'OPML outline in XML', evidence: 'XML text with an <opml> root element' });
      if (local === 'kml') return Object.assign({}, xb, { ext: 'kml', mime: 'application/vnd.google-earth.kml+xml', family: 'KML map data (XML)', desc: 'Keyhole Markup Language map data', evidence: 'XML text with a <kml> root element' });
      if (local === 'gpx') return Object.assign({}, xb, { ext: 'gpx', mime: 'application/gpx+xml', family: 'GPS track (XML)', desc: 'GPS Exchange Format track data', evidence: 'XML text with a <gpx> root element' });
      if (local === 'osm') return Object.assign({}, xb, { ext: 'osm', mime: 'application/x-osm+xml', family: 'OpenStreetMap data (XML)', desc: 'OpenStreetMap XML map data', evidence: 'XML text with an <osm> root element' });
      if (local === 'playlist' && /xspf\.org/i.test(open)) return Object.assign({}, xb, { ext: 'xspf', mime: 'application/xspf+xml', family: 'XSPF playlist (XML)', desc: 'XML Shareable Playlist Format (XSPF)', evidence: 'XML text with a <playlist> root element and the xspf.org namespace' });
      if (local === 'nzb') return Object.assign({}, xb, { ext: 'nzb', mime: 'application/x-nzb', family: 'NZB download list (XML)', desc: 'Usenet NZB download list', evidence: 'XML text with an <nzb> root element' });
      if (local === 'fictionbook') {
        if (/fictionbook\.org/i.test(open)) return { ext: 'fb3', mime: 'application/x-fictionbook+xml', kind: 'ebook', family: 'FictionBook 3 ebook', desc: 'FictionBook 3 (FB3) ebook in XML', evidence: 'XML text with a <FictionBook> root in the FictionBook 3 namespace', via: 'content', confidence: 'certain' };
        return { ext: 'fb2', mime: 'application/x-fictionbook+xml', kind: 'ebook', family: 'FictionBook ebook', desc: 'FictionBook (FB2) ebook in XML', evidence: 'XML text with a <FictionBook> root element', via: 'content', confidence: 'certain' };
      }
      if (local === 'abiword') return { ext: 'abw', mime: 'application/x-abiword', kind: 'document', family: 'AbiWord document', desc: 'AbiWord word processor document (XML)', evidence: 'XML text with an <abiword> root element', via: 'content', confidence: 'certain' };
      if (local === 'collada') return { ext: 'dae', mime: 'model/vnd.collada+xml', kind: 'model', family: 'COLLADA 3D model', desc: 'COLLADA 3D model in XML', evidence: 'XML text with a <COLLADA> root element', via: 'content', confidence: 'certain' };
      if (local === 'x3d') return { ext: 'x3d', mime: 'model/x3d+xml', kind: 'model', family: 'X3D scene', desc: 'X3D scene in XML', evidence: 'XML text with an <X3D> root element', via: 'content', confidence: 'certain' };
      if (local === 'schema' && /xmlschema/i.test(open)) return Object.assign({}, xb, { ext: 'xsd', family: 'XML schema', desc: 'XML Schema definition (XSD)', evidence: 'XML text with a schema root in the XMLSchema namespace' });
      if ((root === 'xsl:stylesheet' || root === 'xsl:transform' || ((local === 'stylesheet' || local === 'transform') && /xslt/i.test(open)))) return Object.assign({}, xb, { ext: 'xsl', mime: 'application/xslt+xml', family: 'XSLT style sheet', desc: 'XSLT style sheet in XML', evidence: 'XML text with an XSLT style sheet root element' });
      if (local === 'document' && /oasis:names:tc:opendocument/.test(open)) {
        const mt = /office:mimetype\s*=\s*"[^"]*opendocument\.([a-z]+)/i.exec(t.slice(0, 2048));
        if (mt && mt[1].toLowerCase() === 'text') return { ext: 'fodt', mime: 'application/vnd.oasis.opendocument.text-flat-xml', kind: 'document', family: 'Flat OpenDocument text', desc: 'OpenDocument text in one flat XML file', evidence: 'XML text with an office:document root and the OpenDocument text mimetype', via: 'content', confidence: 'certain' };
        if (mt && mt[1].toLowerCase() === 'spreadsheet') return { ext: 'fods', mime: 'application/vnd.oasis.opendocument.spreadsheet-flat-xml', kind: 'sheet', family: 'Flat OpenDocument spreadsheet', desc: 'OpenDocument spreadsheet in one flat XML file', evidence: 'XML text with an office:document root and the OpenDocument spreadsheet mimetype', via: 'content', confidence: 'certain' };
        if (mt && mt[1].toLowerCase() === 'presentation') return { ext: 'fodp', mime: 'application/vnd.oasis.opendocument.presentation-flat-xml', kind: 'slides', family: 'Flat OpenDocument presentation', desc: 'OpenDocument presentation in one flat XML file', evidence: 'XML text with an office:document root and the OpenDocument presentation mimetype', via: 'content', confidence: 'certain' };
      }
      if (local === 'score-partwise' || local === 'score-timewise') return Object.assign({}, xb, { ext: 'musicxml', mime: 'application/vnd.recordare.musicxml+xml', kind: 'text', family: 'MusicXML score', desc: 'MusicXML sheet music', evidence: 'XML text with a <' + root + '> root element' });
      if (local === 'tt' && /ttml/.test(open)) return Object.assign({}, xb, { ext: 'ttml', mime: 'application/ttml+xml', kind: 'text', family: 'Timed Text Markup (TTML)', desc: 'TTML subtitles and captions', evidence: 'XML text with a <tt> root and the TTML namespace' });
      if (local === 'smil') return Object.assign({}, xb, { ext: 'smil', mime: 'application/smil+xml', kind: 'text', family: 'SMIL multimedia (XML)', desc: 'Synchronized Multimedia Integration Language document', evidence: 'XML text with a <smil> root element' });
      if (local === 'mods' && /loc\.gov\/mods/.test(open)) return Object.assign({}, xb, { ext: 'mods', mime: 'application/mods+xml', kind: 'text', family: 'MODS metadata (XML)', desc: 'Metadata Object Description Schema record', evidence: 'XML text with a <mods> root in the Library of Congress namespace' });
      if (local === 'mei' && /music-encoding\.org/.test(open)) return Object.assign({}, xb, { ext: 'mei', mime: 'application/mei+xml', kind: 'text', family: 'MEI music encoding (XML)', desc: 'Music Encoding Initiative document', evidence: 'XML text with an <mei> root in the music-encoding namespace' });
      if (local === 'package' && (open.indexOf('unique-identifier') !== -1 || /idpf\.org|oebps/.test(open))) return Object.assign({}, xb, { ext: 'opf', mime: 'application/oebps-package+xml', kind: 'text', family: 'EPUB package (OPF)', desc: 'EPUB/OPF package document in XML', evidence: 'XML text with a <package> root and an OPF namespace or unique-identifier' });
      if (local === 'visiodocument') {
        const ne = canonExt(nameExt);
        const vx = ne === 'vsx' || ne === 'vtx' ? ne : 'vdx';
        return { ext: vx, mime: 'application/vnd.visio', kind: 'document', family: 'Visio XML ' + (vx === 'vsx' ? 'stencil (VSX)' : vx === 'vtx' ? 'template (VTX)' : 'drawing (VDX)'), desc: 'Microsoft Visio XML ' + (vx === 'vsx' ? 'stencil' : vx === 'vtx' ? 'template' : 'drawing'), evidence: 'XML text with a <VisioDocument> root element', via: 'content', confidence: 'certain' };
      }
      return Object.assign({}, xb, { ext: 'xml', family: 'XML data', desc: 'eXtensible Markup Language data', evidence: 'Well-formed-looking XML text' });
    }
    // Calendar and contacts
    if (/^BEGIN:VCALENDAR/.test(trimmed)) return { ext: 'ics', mime: 'text/calendar', kind: 'text', family: 'iCalendar file', desc: 'Calendar events (ICS)', evidence: 'Text starting with BEGIN:VCALENDAR', via: 'content', confidence: 'certain' };
    if (/^BEGIN:VCARD/.test(trimmed)) return { ext: 'vcf', mime: 'text/vcard', kind: 'text', family: 'vCard contact', desc: 'Electronic business card (VCF)', evidence: 'Text starting with BEGIN:VCARD', via: 'content', confidence: 'certain' };
    // OpenPGP armor (GPG)
    if (/^-----BEGIN PGP (MESSAGE|PUBLIC KEY BLOCK|PRIVATE KEY BLOCK|SIGNATURE)-----/.test(trimmed)) {
      const what = /^-----BEGIN PGP ([A-Z ]+)-----/.exec(trimmed)[1];
      if (canonExt(nameExt) === 'pgp') return { ext: 'pgp', mime: 'application/pgp-encrypted', kind: 'data', family: 'OpenPGP data (PGP)', desc: 'OpenPGP ' + what.toLowerCase() + ' in ASCII armor (PGP)', evidence: 'Text starting with -----BEGIN PGP ' + what + '-----; name ends in .pgp', via: 'content', confidence: 'certain' };
      return { ext: 'gpg', mime: 'application/pgp-encrypted', kind: 'data', family: 'OpenPGP data (GPG)', desc: 'OpenPGP ' + what.toLowerCase() + ' in ASCII armor', evidence: 'Text starting with -----BEGIN PGP ' + what + '-----', via: 'content', confidence: 'certain' };
    }
    // PEM
    if (/^-----BEGIN [A-Z0-9 ]+-----/.test(trimmed)) {
      const what = /^-----BEGIN ([A-Z0-9 ]+)-----/.exec(trimmed)[1];
      if (what === 'PKCS7' || what === 'PKCS #7') return { ext: 'p7b', mime: 'application/x-pkcs7-certificates', kind: 'text', family: 'PKCS#7 certificate bundle (P7B)', desc: 'PKCS#7 certificate chain (PEM armor)', evidence: 'Text starting with -----BEGIN ' + what + '-----', via: 'content', confidence: 'certain' };
      if (what === 'CERTIFICATE REQUEST' || what === 'NEW CERTIFICATE REQUEST') return { ext: 'csr', mime: 'application/pkcs10', kind: 'text', family: 'Certificate signing request (CSR)', desc: 'PKCS#10 certificate signing request (PEM)', evidence: 'Text starting with -----BEGIN ' + what + '-----', via: 'content', confidence: 'certain' };
      return { ext: 'pem', mime: 'application/x-pem-file', kind: 'text', family: 'PEM ' + what.toLowerCase(), desc: 'PEM encoded certificate or key (' + what + ')', evidence: 'Text starting with -----BEGIN ' + what + '-----', via: 'content', confidence: 'certain' };
    }
    // Email
    const firstLines = t.slice(0, 8192).split(/\r?\n/).slice(0, 12);
    let headerHits = 0;
    for (const ln of firstLines) {
      if (/^(Received|From|To|Cc|Subject|Date|MIME-Version|Return-Path|Delivered-To|Message-ID|Content-Type|Reply-To|X-[A-Za-z-]+):/i.test(ln)) headerHits++;
      if (ln.trim() === '' && headerHits > 0) break;
    }
    if (headerHits >= 2 && !/^\{/.test(trimmed)) {
      return { ext: 'eml', mime: 'message/rfc822', kind: 'mail', family: 'Email message', desc: 'Internet email message (EML)', evidence: 'Mail header lines (' + headerHits + ' found) at the top', via: 'content', confidence: 'likely' };
    }
    // Shebang
    if (t.startsWith('#!')) {
      const line = t.split(/\r?\n/, 1)[0].toLowerCase();
      const lang = /python/.test(line) ? ['py', 'Python script'] : /node|deno|bun/.test(line) ? ['js', 'Node.js script'] : /ruby/.test(line) ? ['rb', 'Ruby script'] : /perl/.test(line) ? ['pl', 'Perl script'] : /php/.test(line) ? ['php', 'PHP script'] : /lua/.test(line) ? ['lua', 'Lua script'] : /(ba|z|k)?sh\b/.test(line) ? ['sh', 'Shell script'] : ['', 'Script'];
      const shellName = ['sh', 'bash', 'zsh', 'ksh', 'fish'].includes(canonExt(nameExt)) ? canonExt(nameExt) : '';
      const langExt = lang[0] === 'sh' && shellName ? shellName : (lang[0] || (TEXT_EXTS.has(canonExt(nameExt)) ? canonExt(nameExt) : 'sh'));
      return { ext: langExt, mime: 'text/x-script', kind: 'code', family: lang[1], desc: lang[1] + ' with a #! line', evidence: 'Shebang line "' + esc(line.slice(0, 60)) + '" at byte 0', via: 'content', confidence: 'certain' };
    }
    // Name extension: structured text and code
    const ne = canonExt(nameExt);
    const TEXT_EXT = {
      csv: ['csv', 'text/csv', 'text', 'CSV table', 'Comma-separated values table'],
      tsv: ['tsv', 'text/tab-separated-values', 'text', 'TSV table', 'Tab-separated values table'],
      md: ['md', 'text/markdown', 'text', 'Markdown text', 'Markdown document'],
      rst: ['rst', 'text/x-rst', 'text', 'reStructuredText', 'reStructuredText document'],
      adoc: ['adoc', 'text/asciidoc', 'text', 'AsciiDoc', 'AsciiDoc document'],
      org: ['org', 'text/org', 'text', 'Org-mode notes', 'Org-mode document'],
      tex: ['tex', 'application/x-tex', 'text', 'TeX source', 'TeX or LaTeX source'],
      xml: ['xml', 'application/xml', 'text', 'XML data', 'eXtensible Markup Language data'],
      yaml: ['yaml', 'application/yaml', 'text', 'YAML data', 'YAML configuration or data'],
      toml: ['toml', 'application/toml', 'text', 'TOML data', 'TOML configuration'],
      ini: ['ini', 'text/plain', 'text', 'INI settings', 'Configuration settings (INI)'],
      log: ['log', 'text/plain', 'text', 'Log file', 'Plain-text log'],
      srt: ['srt', 'application/x-subrip', 'text', 'SubRip subtitles', 'SubRip subtitle text'],
      vtt: ['vtt', 'text/vtt', 'text', 'WebVTT subtitles', 'Web Video Text Tracks subtitles'],
      html: ['html', 'text/html', 'text', 'HTML page', 'HyperText Markup Language page'],
      json: ['json', 'application/json', 'text', 'JSON data', 'JSON data'],
      sql: ['sql', 'application/sql', 'code', 'SQL script', 'SQL statements'],
      ass: ['ass', 'text/x-ssa', 'text', 'Advanced SubStation subtitles', 'Advanced SubStation Alpha subtitle text'],
      ssa: ['ssa', 'text/x-ssa', 'text', 'SubStation subtitles', 'SubStation Alpha subtitle text'],
      sub: ['sub', 'text/plain', 'text', 'MicroDVD subtitles', 'Subtitle text'],
      lrc: ['lrc', 'text/plain', 'text', 'Lyrics file', 'Timed song lyrics (LRC)'],
      sfv: ['sfv', 'text/plain', 'text', 'Checksum list', 'Simple file verification checksum list'],
      m3u: ['m3u', 'audio/x-mpegurl', 'text', 'M3U playlist', 'Media playlist (M3U)'],
      m3u8: ['m3u8', 'application/vnd.apple.mpegurl', 'text', 'M3U8 playlist', 'Media playlist (M3U8)'],
      pls: ['pls', 'audio/x-scpls', 'text', 'PLS playlist', 'Shoutcast or Winamp playlist'],
      nfo: ['nfo', 'text/plain', 'text', 'Info text', 'Plain-text information file'],
      properties: ['properties', 'text/plain', 'text', 'Properties settings', 'Java-style settings file'],
      env: ['env', 'text/plain', 'text', 'Environment settings', 'Environment variable settings'],
      cfg: ['cfg', 'text/plain', 'text', 'Configuration file', 'Plain-text configuration'],
      conf: ['conf', 'text/plain', 'text', 'Configuration file', 'Plain-text configuration'],
      yml: ['yml', 'application/yaml', 'text', 'YAML data', 'YAML configuration or data'],
      bib: ['bib', 'text/x-bibtex', 'text', 'BibTeX bibliography', 'BibTeX reference list'],
      mbox: ['mbox', 'application/mbox', 'text', 'Mailbox file', 'Stored email messages (mbox)'],
      sam: ['sam', 'text/x-sam', 'text', 'SAM alignment file', 'Sequence Alignment Map alignment (SAM)'],
    };
    const CODE_EXT = {
      js: ['JavaScript', 'text/javascript'], mjs: ['JavaScript module', 'text/javascript'], cjs: ['JavaScript (CommonJS)', 'text/javascript'], jsx: ['React JSX', 'text/javascript'], ts: ['TypeScript', 'text/typescript'], tsx: ['TypeScript JSX', 'text/typescript'],
      css: ['CSS style sheet', 'text/css'], scss: ['Sass style sheet (SCSS)', 'text/x-scss'], sass: ['Sass style sheet (indented)', 'text/x-sass'], less: ['Less style sheet', 'text/x-less'],
      hs: ['Haskell source', 'text/x-haskell'], ex: ['Elixir source', 'text/x-elixir'], exs: ['Elixir script', 'text/x-elixir'], erl: ['Erlang source', 'text/x-erlang'], clj: ['Clojure source', 'text/x-clojure'], cljs: ['ClojureScript source', 'text/x-clojure'],
      scala: ['Scala source', 'text/x-scala'], groovy: ['Groovy source', 'text/x-groovy'], vb: ['Visual Basic source', 'text/x-vb'], vbs: ['VBScript', 'text/x-vb'], fs: ['F# source', 'text/x-fsharp'], fsx: ['F# script', 'text/x-fsharp'],
      elm: ['Elm source', 'text/plain'], nim: ['Nim source', 'text/x-nim'], zig: ['Zig source', 'text/x-zig'], jl: ['Julia source', 'text/x-julia'], tcl: ['Tcl script', 'text/x-tcl'], awk: ['AWK script', 'text/x-awk'], coffee: ['CoffeeScript', 'text/coffeescript'],
      proto: ['Protocol Buffers definition', 'text/plain'], asm: ['Assembly source', 'text/x-asm'], s: ['Assembly source', 'text/x-asm'], kts: ['Kotlin script', 'text/x-kotlin'], gradle: ['Gradle build script', 'text/plain'], fish: ['Fish shell script', 'text/plain'],
      py: ['Python script', 'text/x-python'], rb: ['Ruby script', 'text/x-ruby'], go: ['Go source', 'text/x-go'], rs: ['Rust source', 'text/x-rust'], c: ['C source', 'text/x-c'], h: ['C header', 'text/x-c'], cpp: ['C++ source', 'text/x-c++'], hpp: ['C++ header', 'text/x-c++'], cs: ['C# source', 'text/x-csharp'], java: ['Java source', 'text/x-java'], kt: ['Kotlin source', 'text/x-kotlin'], swift: ['Swift source', 'text/x-swift'], php: ['PHP script', 'text/x-php'], sh: ['Shell script', 'application/x-sh'], bash: ['Bash script', 'application/x-sh'], zsh: ['Zsh script', 'application/x-sh'], bat: ['Batch file', 'text/x-batch'], cmd: ['Batch file', 'text/x-batch'], ps1: ['PowerShell script', 'text/x-powershell'], lua: ['Lua script', 'text/x-lua'], pl: ['Perl script', 'text/x-perl'], r: ['R source', 'text/x-r'], dart: ['Dart source', 'text/x-dart'], vue: ['Vue component', 'text/plain'], svelte: ['Svelte component', 'text/plain'], graphql: ['GraphQL query', 'text/plain'], diff: ['Diff patch', 'text/x-diff'], patch: ['Diff patch', 'text/x-diff'], dockerfile: ['Dockerfile', 'text/plain'], cmake: ['CMake script', 'text/plain'], mk: ['Makefile', 'text/x-makefile'], pas: ['Pascal source', 'text/x-pascal'], f90: ['Fortran source', 'text/x-fortran'], cob: ['COBOL source', 'text/plain'], cbl: ['COBOL source', 'text/plain'], ada: ['Ada source', 'text/x-ada'], d: ['D source', 'text/x-d'], sv: ['SystemVerilog source', 'text/plain'], ahk: ['AutoHotkey script', 'text/plain'], applescript: ['AppleScript', 'text/plain'], au3: ['AutoIt script', 'text/plain'], bas: ['BASIC source', 'text/x-basic'], erb: ['Embedded Ruby template (ERB)', 'text/plain'], jsp: ['JavaServer Pages (JSP)', 'text/x-jsp'], for: ['Fortran source', 'text/x-fortran'], f77: ['Fortran 77 source', 'text/x-fortran'] };
    if (TEXT_EXT[ne] && ne !== 'html' && ne !== 'json' && ne !== 'xml') {
      const r = TEXT_EXT[ne];
      return { ext: r[0], mime: r[1], kind: r[2], family: r[3], desc: r[4], evidence: 'Readable ' + 'text; .' + ne + ' is a ' + r[3] + ' name', via: 'extension', confidence: 'likely' };
    }
    if (CODE_EXT[ne]) {
      const r = CODE_EXT[ne];
      return { ext: ne, mime: r[1], kind: 'code', family: r[0], desc: 'Source code (' + r[0] + ')', evidence: 'Readable text; .' + ne + ' is a source-code name', via: 'extension', confidence: 'likely' };
    }
    // Delimited table without a telling name
    if (t.length < 4194304) {
      const lines = t.split(/\r?\n/).filter((l) => l.trim() !== '').slice(0, 6);
      if (lines.length >= 2) {
        for (const d of ['\t', ',', ';']) {
          const counts = lines.map((l) => l.split(d).length - 1);
          const c0 = counts[0];
          if (c0 >= 1 && counts.every((c) => c === c0) && !lines.some((l) => l.length > 500)) {
            const shortCells = lines.every((l) => l.split(d).every((cell) => cell.length < 120));
            if (delimiterPlausible(lines, d, c0) && shortCells) {
              const isTab = d === '\t';
              return { ext: isTab ? 'tsv' : 'csv', mime: isTab ? 'text/tab-separated-values' : 'text/csv', kind: 'text', family: isTab ? 'TSV table' : 'CSV table', desc: (isTab ? 'Tab' : 'Comma') + '-separated values table', evidence: 'Readable text; every line has ' + c0 + ' "' + (isTab ? 'tab' : d) + '" separator' + (c0 === 1 ? '' : 's'), via: 'content', confidence: 'likely' };
            }
          }
        }
      }
    }
    // Plain text
    return { ext: 'txt', mime: 'text/plain', kind: 'text', family: 'Plain text', desc: 'Plain text file', evidence: 'Readable text with no special structure', via: 'text', confidence: 'certain' };
  }
  function delimiterPlausible(lines, d, count) {
    // a comma or semicolon between words usually has a space after it, or numbers; keep only lines that look like records
    if (d === '\t') return true;
    return lines.every((l) => {
      const parts = l.split(d);
      if (parts.some((p) => p.trim() === '' && count > 1)) return false;
      return true;
    });
  }

  /* ---------- name check ---------- */
  /* Generic extensions that say nothing about the type. */
  const GENERIC_EXTS = new Set(['bin', 'dat', 'raw', 'tmp', 'temp', 'dmp', 'dump', 'img', 'ole', 'riff', 'iff', 'out', 'bak', 'file', 'part', 'crdownload', 'download']);
  /* Text names that do not claim one strict format: any readable text may use them. */
  const GENERIC_TEXT_EXTS = new Set(['txt', 'text', 'log', 'nfo', 'readme', 'md', 'markdown', 'rst', 'adoc', 'org', 'tex', 'bib']);
  /* Formats that are stored inside XML: an .xml name fits them. */
  const XML_FORMATS = new Set(['rss', 'atom', 'ofx', 'opml', 'kml', 'gpx', 'osm', 'xspf', 'nzb', 'fb2', 'fb3', 'abw', 'dae', 'x3d', 'xsd', 'xsl', 'fodt', 'fods', 'fodp', 'musicxml', 'ttml', 'smil', 'mods', 'mei', 'opf', 'vdx', 'vsx', 'vtx', 'svg']);
  function isKnownExt(ne) {
    if (TEXT_EXTS.has(ne) || BINARY_KNOWN.has(ne)) return true;
    const cat = getCatalog();
    return !!(cat && cat.byExt && cat.byExt[ne]);
  }
  /* A catalog alias name, mapped to the type it is another name for. */
  function nameAliasTarget(ne) {
    const cat = getCatalog();
    const t = cat && cat.byExt && cat.byExt[ne];
    if (t && t.how === 'alias' && t.aliasOf) return canonExt(t.aliasOf);
    return null;
  }
  function matchesName(v, nameExt) {
    const ne = canonExt(nameExt);
    if (!ne) return null;
    if (GENERIC_EXTS.has(ne)) return null;
    const de = canonExt(v.ext);
    if (de && ne === de) return true;
    if (de && nameAliasTarget(ne) === de) return true;
    if (de && ne === 'xml' && XML_FORMATS.has(de)) return true;
    const textish = v.kind === 'text' || v.kind === 'code' || v.kind === 'mail';
    if (textish) {
      if (GENERIC_TEXT_EXTS.has(ne)) return true;
      if (isKnownExt(ne)) return false;
      return null;
    }
    // same family groups
    const groups = [['zip', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub', 'cbz', 'jar', 'apk', 'xps'], ['doc', 'xls', 'ppt', 'msg', 'ole', 'vsd', 'pub']];
    for (const g of groups) if (g.includes(de) && g.includes(ne)) return false;
    // another known type with a different name: the name is wrong
    if (isKnownExt(ne)) return false;
    return null;
  }

  /* ---------- main ---------- */
  function identify(bytes, name, opts) {
    opts = opts || {};
    const nameExt = extOf(name);
    const len = bytes ? bytes.length : 0;
    const v = {
      ext: '', mime: 'application/octet-stream', kind: 'other', family: 'Empty file', desc: 'No bytes', evidence: 'The file has 0 bytes', confidence: 'certain', via: 'magic',
      nameExt, nameMatches: null, mismatch: false, text: null, sub: null,
    };
    if (!bytes || !len) { v.family = 'Empty file'; v.desc = 'A file with no content'; v.mismatch = false; return v; }

    const finish = (res) => {
      Object.assign(v, res);
      if (!v.evidence) v.evidence = res.family;
      const m = matchesName(v, nameExt);
      v.nameMatches = m;
      v.mismatch = m === false;
      return v;
    };

    // 1. ZIP family first (needs the entry names)
    if (at(bytes, 0, 'PK\x03\x04') || at(bytes, 0, 'PK\x05\x06') || at(bytes, 0, 'PK\x07\x08')) {
      let names = opts.zipNames || null;
      if (!names) names = quickZipNames(bytes);
      const res = zipVerdict(names, nameExt);
      if (names) res.evidence += '; ' + names.length + ' entr' + (names.length === 1 ? 'y' : 'ies');
      return finish(res);
    }

    // 1b. A byte order mark means text for sure: check it before binary signatures
    // (FF FE 48 00... looks like an MP3 frame header FF FE to a loose check).
    const bomEnc = (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) ? 'utf-8'
      : (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) ? 'utf-16le'
        : (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) ? 'utf-16be' : null;
    if (bomEnc) {
      try {
        const text = new TextDecoder(bomEnc).decode(bytes);
        const res = textSubtype(text, nameExt, len);
        res.text = bomEnc;
        res.evidence = 'Byte order mark at byte 0 (text decoded as ' + encName(bomEnc) + '); ' + res.evidence;
        return finish(res);
      } catch (e) { /* not usable as text: go on */ }
    }

    // Compressed data with a telling name (SVGZ, compressed AbiWord, R data)
    {
      const ne = canonExt(nameExt);
      const gz = bytes[0] === 0x1F && bytes[1] === 0x8B;
      const xz = at(bytes, 0, '\xFD7zXZ\x00');
      const bz = at(bytes, 0, 'BZh') && bytes[3] >= 0x31 && bytes[3] <= 0x39;
      const zst = bytes[0] === 0x28 && bytes[1] === 0xB5 && bytes[2] === 0x2F && bytes[3] === 0xFD;
      const comp = gz ? 'gzip' : xz ? 'XZ' : bz ? 'bzip2' : zst ? 'Zstandard' : '';
      if (comp) {
        const c = {
          svgz: gz && ['svgz', 'image/svg+xml', 'image', 'Compressed SVG image', 'Gzip-compressed SVG image (SVGZ)'],
          abw: gz && ['abw', 'application/x-abiword', 'document', 'AbiWord document (compressed)', 'Gzip-compressed AbiWord document'],
          bam: gz && ['bam', 'application/x-bam', 'data', 'BAM alignment', 'BGZF-compressed BAM alignment'],
          rdata: ['rdata', 'application/x-rdata', 'data', 'R data file', 'R workspace data (' + comp + ')'],
          rds: ['rds', 'application/x-rds', 'data', 'R data file (RDS)', 'R serialized data object (' + comp + ')'],
          orc: ['orc', 'application/octet-stream', 'data', 'R object cache', 'R object cache file (' + comp + ')'],
        }[ne];
        if (c) return finish({ ext: c[0], mime: c[1], kind: c[2], family: c[3], desc: c[4], evidence: comp + ' data at byte 0; name ends in .' + ne, confidence: 'likely', via: 'magic' });
      }
    }

    // 2. Special multi-byte checks
    const special = [peVerdict, elfVerdict, machoVerdict, ftypVerdict, mp3Verdict, aacVerdict, bmpVerdict, emfVerdict, tsVerdict, vdiVerdict, iccVerdict, bzipVerdict, fntVerdict, wbmpVerdict, dbfVerdict, mdbVerdict, oleVerdict, torrentVerdict, tgaVerdict, crwVerdict, eotVerdict, pfbVerdict, pycVerdict, kdbxVerdict, dwgVerdict, s3mVerdict, modVerdict, threedsVerdict, blendVerdict, fbxVerdict, matVerdict, mdfVerdict, asn1Verdict, wpdVerdict, lzhVerdict, lzmaVerdict, zpaqVerdict, sitVerdict, arcVerdict, shpVerdict, evtVerdict, csoVerdict];
    for (const fn of special) {
      const r = fn(bytes, nameExt);
      if (r) return finish(r);
    }
    // TIFF and camera RAW
    if (at(bytes, 0, 'II*\x00') || at(bytes, 0, 'MM\x00*')) {
      if (at(bytes, 8, 'CR\x02\x00')) return finish({ ext: 'cr2', mime: 'image/x-canon-cr2', kind: 'image', family: 'Canon RAW photo', desc: 'Canon CR2 camera RAW (TIFF based)', evidence: 'TIFF header with CR2 mark at byte 8', confidence: 'certain', via: 'magic' });
      const raw = tiffRawVerdict(bytes, nameExt);
      if (raw) return finish(raw);
      return finish({ ext: 'tif', mime: 'image/tiff', kind: 'image', family: 'TIFF image', desc: 'Tagged Image File Format image', evidence: 'TIFF header "' + hexTail(bytes, 0, 4) + '" at byte 0', confidence: 'certain', via: 'magic' });
    }
    if (at(bytes, 0, 'IIRO') || at(bytes, 0, 'MMOR') || at(bytes, 0, 'IIRS')) return finish({ ext: 'orf', mime: 'image/x-olympus-orf', kind: 'image', family: 'Olympus RAW photo', desc: 'Olympus ORF camera RAW', evidence: 'ORF header at byte 0', confidence: 'certain', via: 'magic' });

    // 3. Fixed offset signatures
    for (const r of SIG) {
      if (at(bytes, r[0], r[1])) {
        const out = { ext: r[2], mime: r[3], kind: r[4], family: r[5], desc: r[6], evidence: r[5] + ' signature ' + hexTail(bytes, r[0], Math.min(8, r[1].length)) + ' at byte ' + r[0], confidence: 'certain', via: 'magic' };
        // refinements
        if (r[2] === 'psd' && u16be(bytes, 4) === 0 && u16be(bytes, 6) === 2) {
          out.ext = 'psb'; out.family = 'Photoshop large image'; out.desc = 'Adobe Photoshop large document (PSB)'; out.evidence = '8BPS at byte 0; version 2 (large document)';
        }
        if (r[2] === 'au' && canonExt(nameExt) === 'snd') {
          out.ext = 'snd'; out.family = 'Sound audio (SND)'; out.desc = 'Sound audio file (Sun/NeXT AU header)'; out.evidence = 'AU header ".snd" at byte 0; name ends in .snd';
        }
        if (r[2] === 'pst' && canonExt(nameExt) === 'ost') {
          out.ext = 'ost'; out.family = 'Outlook offline data (OST)'; out.desc = 'Microsoft Outlook offline folders (OST)'; out.evidence = '!BDN at byte 0; name ends in .ost';
        }
        if (r[2] === 'sqlite' && canonExt(nameExt) === 'gpkg' && at(bytes, 68, 'GPKG')) {
          out.ext = 'gpkg'; out.mime = 'application/geopackage+sqlite3'; out.family = 'GeoPackage (SQLite)'; out.desc = 'GeoPackage geospatial database (SQLite)'; out.evidence = 'SQLite format 3 at byte 0 and GPKG at byte 68; name ends in .gpkg';
        }
        if (r[2] === 'nc' && canonExt(nameExt) === 'cdf') {
          out.ext = 'cdf'; out.family = 'NetCDF classic data (CDF)'; out.desc = 'NetCDF classic or 64-bit offset data (CDF)'; out.evidence = out.evidence + '; name ends in .cdf';
        }
        if (r[2] === 'glb' && canonExt(nameExt) === 'vrm') {
          out.ext = 'vrm'; out.mime = 'model/vrm'; out.family = 'VRM 3D avatar'; out.desc = 'VRM 3D avatar (glTF binary)'; out.evidence = 'glTF at byte 0 and the .vrm name';
        }
        if (r[2] === 'mdmp' && canonExt(nameExt) === 'hdmp') {
          out.ext = 'hdmp'; out.family = 'Windows heap dump (HDMP)'; out.desc = 'Microsoft Windows heap dump (minidump format)'; out.evidence = 'MDMP at byte 0; name ends in .hdmp';
        }
        if (r[2] === 'plist' && canonExt(nameExt) === 'nib') {
          out.ext = 'nib'; out.mime = 'application/x-nib'; out.family = 'Interface Builder resources (NIB)'; out.desc = 'Apple Interface Builder user interface (binary plist)'; out.evidence = 'bplist00 at byte 0; name ends in .nib';
        }
        if (r[2] === 'reg' && canonExt(nameExt) === 'bcd') {
          out.ext = 'bcd'; out.family = 'Windows boot configuration (BCD)'; out.desc = 'Microsoft Windows boot configuration data (registry hive)'; out.evidence = 'regf at byte 0; name ends in .bcd';
        }
        if (r[2] === 'reg' && canonExt(nameExt) === 'hiv') {
          out.ext = 'hiv'; out.family = 'Windows NT registry hive (HIV)'; out.desc = 'Windows NT registry hive'; out.evidence = 'regf at byte 0; name ends in .hiv';
        }
        if (r[2] === 'wim' && canonExt(nameExt) === 'swm') {
          out.ext = 'swm'; out.mime = 'application/x-ms-wim'; out.family = 'Windows Imaging split file (SWM)'; out.desc = 'Windows Imaging Format split archive (SWM)'; out.evidence = 'MSWIM at byte 0; name ends in .swm';
        }
        if (r[2] === 'wim' && canonExt(nameExt) === 'esd') {
          out.ext = 'esd'; out.mime = 'application/x-ms-wim'; out.family = 'Windows Electronic Software Download (ESD)'; out.desc = 'Windows encrypted software download image (ESD, WIM format)'; out.evidence = 'MSWIM at byte 0; name ends in .esd';
        }
        if (r[2] === 'qcow2' && u32be(bytes, 4) === 1) {
          out.ext = 'qcow'; out.mime = 'application/x-qcow'; out.family = 'QEMU QCOW disk image (v1)'; out.desc = 'QEMU Copy-On-Write v1 disk'; out.evidence = 'QFI FB at byte 0; version 1 at byte 4';
        }
        if (r[2] === 'amr' && at(bytes, 0, '#!AMR-WB')) {
          out.ext = 'awb'; out.mime = 'audio/amr-wb'; out.family = 'AMR-WB audio'; out.desc = 'Adaptive Multi-Rate Wideband audio'; out.evidence = '#!AMR-WB at byte 0';
        }
        if (r[2] === 'ac3' && canonExt(nameExt) === 'eac3') {
          out.ext = 'eac3'; out.mime = 'audio/eac3'; out.family = 'Dolby Digital Plus (E-AC-3)'; out.desc = 'Dolby Digital Plus audio (E-AC-3)'; out.evidence = '0B 77 sync word at byte 0; name ends in .eac3';
        }
        if (r[2] === 'a' && canonExt(nameExt) === 'ar') {
          out.ext = 'ar'; out.family = 'Unix ar archive (AR)'; out.desc = 'Unix static library or archive (AR)'; out.evidence = '!<arch> at byte 0; name ends in .ar';
        }
        if (r[2] === 'plist' && canonExt(nameExt) === 'webloc') {
          out.ext = 'webloc'; out.mime = 'application/x-plist'; out.family = 'Safari web link (WEBLOC)'; out.desc = 'macOS web shortcut (binary plist)'; out.evidence = 'bplist00 at byte 0; name ends in .webloc';
        }
        if (r[2] === 'mpg' && at(bytes, 0, '\x00\x00\x01\xBA') && canonExt(nameExt) === 'vob') {
          out.ext = 'vob'; out.mime = 'video/dvd'; out.family = 'DVD video (VOB)'; out.desc = 'DVD video object (MPEG program stream)'; out.evidence = 'MPEG program stream 00 00 01 BA at byte 0; name ends in .vob';
        }
        if (r[2] === 'mpg' && at(bytes, 0, '\x00\x00\x01\xB3') && canonExt(nameExt) === 'm2v') {
          out.ext = 'm2v'; out.mime = 'video/mpeg'; out.family = 'MPEG-2 elementary video'; out.desc = 'MPEG-2 video elementary stream'; out.evidence = 'MPEG video sequence header 00 00 01 B3 at byte 0; name ends in .m2v';
        }
        if (r[2] === 'pdf') {
          const ver = String.fromCharCode.apply(null, bytes.subarray(5, 8));
          out.evidence = '%PDF-' + ver + ' at byte 0';
          out.desc = 'Portable Document Format, version ' + ver;
          out.sub = { version: ver };
        }
        if (r[2] === 'ps') {
          if (at(bytes, 0, '%!PS-AdobeFont') || at(bytes, 0, '%!FontType')) {
            out.ext = 'pfa'; out.mime = 'application/x-font-type1'; out.kind = 'font'; out.family = 'Type 1 ASCII font';
            out.desc = 'PostScript Type 1 font (PFA, ASCII)'; out.evidence = '"' + (at(bytes, 0, '%!PS-AdobeFont') ? '%!PS-AdobeFont' : '%!FontType') + '" at byte 0';
          } else if (at(bytes, 0, '%!PS-Adobe')) {
            const headTxt = String.fromCharCode.apply(null, bytes.subarray(0, Math.min(2048, bytes.length)));
            if (/EPSF/.test(headTxt)) { out.ext = 'eps'; out.family = 'EPS image'; out.desc = 'Encapsulated PostScript (EPS)'; }
          }
        }
        if (r[2] === 'mkv') {
          const headTxt = String.fromCharCode.apply(null, bytes.subarray(0, Math.min(4096, bytes.length)));
          if (/webm/i.test(headTxt)) { out.ext = 'webm'; out.mime = 'video/webm'; out.family = 'WebM video'; out.desc = 'WebM video (Matroska container)'; out.evidence = 'EBML header at byte 0 with DocType webm'; }
          else if (canonExt(nameExt) === 'mka' && /matroska/i.test(headTxt)) { out.ext = 'mka'; out.mime = 'audio/x-matroska'; out.kind = 'audio'; out.family = 'Matroska audio'; out.desc = 'Matroska audio file'; out.evidence = 'EBML header at byte 0 with DocType matroska; name ends in .mka'; out.confidence = 'likely'; }
          else out.evidence = 'EBML header 1A 45 DF A3 at byte 0';
        }
        if (r[2] === 'asf') {
          const e = canonExt(nameExt);
          if (e === 'wma') { out.ext = 'wma'; out.mime = 'audio/x-ms-wma'; out.kind = 'audio'; out.family = 'WMA audio'; out.desc = 'Windows Media Audio'; }
          else if (e === 'wmv') { out.ext = 'wmv'; out.mime = 'video/x-ms-wmv'; out.kind = 'video'; out.family = 'WMV video'; out.desc = 'Windows Media Video'; }
        }
        if (r[2] === 'a' && canonExt(nameExt) === 'deb') { out.ext = 'deb'; out.mime = 'application/vnd.debian.binary-package'; out.kind = 'archive'; out.family = 'Debian package'; out.desc = 'Debian software package (ar archive)'; out.evidence = 'ar archive magic "!<arch>" at byte 0; name ends in .deb'; }
        if (r[2] === 'ico' && u16le(bytes, 4) === 0 && bytes.length > 22) { /* empty icon still an icon */ }
        if (r[2] === 'gz') out.desc = 'Gzip compressed data' + (nameExt ? ' (.gz)' : '');
        return finish(out);
      }
    }
    // WAV / AVI / WebP / AIFF on RIFF or FORM
    if (at(bytes, 0, 'RIFF') && bytes.length >= 12) {
      if (at(bytes, 8, 'WEBP')) return finish({ ext: 'webp', mime: 'image/webp', kind: 'image', family: 'WebP image', desc: 'WebP picture', evidence: 'RIFF....WEBP header at byte 0', confidence: 'certain', via: 'magic' });
      if (at(bytes, 8, 'WAVE')) return finish({ ext: 'wav', mime: 'audio/wav', kind: 'audio', family: 'WAV audio', desc: 'Waveform audio (WAV)', evidence: 'RIFF....WAVE header at byte 0', confidence: 'certain', via: 'magic' });
      if (at(bytes, 8, 'ACON')) return finish({ ext: 'ani', mime: 'application/x-ani', kind: 'image', family: 'Animated cursor (ANI)', desc: 'Windows animated cursor', evidence: 'RIFF....ACON header at byte 0', confidence: 'certain', via: 'magic' });
      if (at(bytes, 8, 'sfbk')) return finish({ ext: 'sf2', mime: 'audio/x-soundfont', kind: 'data', family: 'SoundFont 2 bank', desc: 'SoundFont 2 instrument bank', evidence: 'RIFF....sfbk header at byte 0', confidence: 'certain', via: 'magic' });
      if (at(bytes, 8, 'RMID')) {
        const rmid = canonExt(nameExt) === 'rmid';
        return finish({ ext: rmid ? 'rmid' : 'rmi', mime: 'audio/midi', kind: 'audio', family: rmid ? 'RIFF MIDI (RMID)' : 'RIFF MIDI (RMI)', desc: rmid ? 'RIFF-wrapped MIDI (RMID)' : 'RIFF-wrapped MIDI (RMI)', evidence: 'RIFF....RMID header at byte 0' + (rmid ? '; name ends in .rmid' : ''), confidence: 'certain', via: 'magic' });
      }
      if (at(bytes, 8, 'AVI ')) {
        if (canonExt(nameExt) === 'divx') return finish({ ext: 'divx', mime: 'video/x-divx', kind: 'video', family: 'DivX video', desc: 'DivX video (AVI container)', evidence: 'RIFF....AVI header at byte 0; name ends in .divx', confidence: 'certain', via: 'magic' });
        return finish({ ext: 'avi', mime: 'video/x-msvideo', kind: 'video', family: 'AVI video', desc: 'Audio Video Interleave video', evidence: 'RIFF....AVI header at byte 0', confidence: 'certain', via: 'magic' });
      }
      if (at(bytes, 8, 'RMID')) return finish({ ext: 'rmi', mime: 'audio/midi', kind: 'audio', family: 'RIFF MIDI music', desc: 'RIFF MIDI audio', evidence: 'RIFF....RMID header at byte 0', confidence: 'certain', via: 'magic' });
      return finish({ ext: 'riff', mime: 'application/octet-stream', kind: 'data', family: 'RIFF container', desc: 'RIFF data container', evidence: 'RIFF header at byte 0 (' + hexTail(bytes, 8, 4) + ')', confidence: 'likely', via: 'magic' });
    }
    if (at(bytes, 0, 'FORM') && bytes.length >= 12) {
      if (at(bytes, 8, '8SVX')) return finish({ ext: '8svx', mime: 'audio/x-8svx', kind: 'audio', family: 'Amiga 8SVX audio', desc: 'Amiga 8-bit sampled sound (8SVX)', evidence: 'FORM....8SVX header at byte 0', confidence: 'certain', via: 'magic' });
      if (at(bytes, 8, 'AIFF') || at(bytes, 8, 'AIFC')) return finish({ ext: 'aiff', mime: 'audio/aiff', kind: 'audio', family: 'AIFF audio', desc: 'Audio Interchange File Format', evidence: 'FORM....' + hexTail(bytes, 8, 4) + ' header at byte 0', confidence: 'certain', via: 'magic' });
      if (at(bytes, 8, 'LWOB') || at(bytes, 8, 'LWO2')) return finish({ ext: 'lwo', mime: 'application/octet-stream', kind: 'model', family: 'LightWave object', desc: 'LightWave 3D object (LWO)', evidence: 'FORM....' + hexTail(bytes, 8, 4) + ' LightWave header at byte 0', confidence: 'certain', via: 'magic' });
      return finish({ ext: 'iff', mime: 'application/octet-stream', kind: 'data', family: 'IFF container', desc: 'Interchange File Format container', evidence: 'FORM header at byte 0 (' + hexTail(bytes, 8, 4) + ')', confidence: 'likely', via: 'magic' });
    }
    // Ogg subtypes
    if (at(bytes, 0, 'OggS')) {
      const headTxt = String.fromCharCode.apply(null, bytes.subarray(0, Math.min(256, bytes.length)));
      if (/OpusHead/.test(headTxt)) return finish({ ext: 'opus', mime: 'audio/opus', kind: 'audio', family: 'Opus audio', desc: 'Opus audio in an Ogg container', evidence: 'OggS at byte 0 with an OpusHead packet', confidence: 'certain', via: 'magic' });
      if (/theora/i.test(headTxt)) return finish({ ext: 'ogv', mime: 'video/ogg', kind: 'video', family: 'Ogg Theora video', desc: 'Theora video in an Ogg container', evidence: 'OggS at byte 0 with a Theora stream', confidence: 'certain', via: 'magic' });
      if (headTxt.indexOf('\x01video') !== -1) return finish({ ext: 'ogm', mime: 'video/ogg', kind: 'video', family: 'Ogg media', desc: 'Ogg Media video (OGM)', evidence: 'OggS at byte 0 with a video stream header', confidence: 'certain', via: 'magic' });
      return finish({ ext: 'ogg', mime: 'audio/ogg', kind: 'audio', family: 'Ogg audio', desc: 'Ogg Vorbis (or other Ogg) audio', evidence: 'OggS at byte 0', confidence: 'likely', via: 'magic' });
    }
    // Matroska/WebM fallback (bytes 0..3 handled in SIG)
    // TAR
    if (at(bytes, 257, 'ustar')) {
      if (at(bytes, 0, 'metadata.gz') || at(bytes, 0, 'data.tar.gz')) return finish({ ext: 'gem', mime: 'application/x-tar', kind: 'archive', family: 'Ruby gem package', desc: 'RubyGems package (tar with metadata.gz)', evidence: 'TAR header with "ustar" at byte 257 and gem entries at byte 0', confidence: 'certain', via: 'magic' });
      return finish({ ext: 'tar', mime: 'application/x-tar', kind: 'archive', family: 'TAR archive', desc: 'Unix tar archive', evidence: '"ustar" at byte 257', confidence: 'certain', via: 'magic' });
    }
    // ISO 9660
    if (at(bytes, 0x8001, 'CD001')) return finish({ ext: 'iso', mime: 'application/x-iso9660-image', kind: 'disk', family: 'ISO disk image', desc: 'CD/DVD image (ISO 9660)', evidence: '"CD001" at byte 32769', confidence: 'certain', via: 'magic' });
    if (at(bytes, 0x8001, 'BEA01') || at(bytes, 0x8801, 'BEA01') || at(bytes, 0x9001, 'BEA01')) return finish({ ext: 'iso', mime: 'application/x-iso9660-image', kind: 'disk', family: 'UDF disk image', desc: 'Optical disc image (UDF)', evidence: '"BEA01" volume mark in the volume area', confidence: 'likely', via: 'magic' });
    // Tail markers
    if (bytes.length > 4096) {
      if (tailAt(bytes, 'koly')) return finish({ ext: 'dmg', mime: 'application/x-apple-diskimage', kind: 'disk', family: 'Apple disk image', desc: 'macOS disk image (DMG)', evidence: '"koly" trailer in the last 512 bytes', confidence: 'certain', via: 'magic' });
      if (tailAt(bytes, 'conectix')) return finish({ ext: 'vhd', mime: 'application/x-vhd', kind: 'disk', family: 'Virtual hard disk (VHD)', desc: 'Microsoft Virtual Hard Disk', evidence: '"conectix" footer in the last 512 bytes', confidence: 'certain', via: 'magic' });
      if ((bytes.length >= 12 && at(bytes, bytes.length - 12, 'NER5')) || (bytes.length >= 8 && at(bytes, bytes.length - 8, 'NERO'))) return finish({ ext: 'nrg', mime: 'application/octet-stream', kind: 'disk', family: 'Nero disc image', desc: 'Nero Burning ROM disc image (NRG)', evidence: '"NER5" or "NERO" footer at the end of the file', confidence: 'certain', via: 'magic' });
    }
    // gzip with unusual method byte (still 1F 8B)
    if (bytes[0] === 0x1F && bytes[1] === 0x8B) return finish({ ext: 'gz', mime: 'application/gzip', kind: 'archive', family: 'Gzip archive', desc: 'Gzip compressed data', evidence: '1F 8B at byte 0', confidence: 'certain', via: 'magic' });

    // 4. Text?
    const ti = detectText(bytes);
    if (ti) {
      let text = null;
      try {
        if (ti.enc === 'utf-16le' || ti.enc === 'utf-16be') text = new TextDecoder(ti.enc).decode(bytes);
        else text = new TextDecoder(ti.enc === 'utf-8' ? 'utf-8' : 'windows-1252').decode(bytes);
      } catch (e) { text = null; }
      if (text !== null) {
        const res = textSubtype(text, nameExt, len);
        res.text = ti.enc;
        if (!/Readable/.test(res.evidence)) res.evidence = 'Text decoded as ' + encName(ti.enc) + '; ' + res.evidence;
        else res.evidence = 'Text decoded as ' + encName(ti.enc) + (ti.guess ? ' (best guess)' : '');
        return finish(res);
      }
    }

    // 5. Fall back to the name for known types without a signature
    const ne = canonExt(nameExt);
    if (nameExt && EXT_FALLBACK[ne]) {
      const r = EXT_FALLBACK[ne];
      return finish({ ext: r[0], mime: r[1], kind: r[2], family: r[3], desc: r[4], evidence: 'No signature found; the name ends in .' + nameExt + '. The bytes do not prove this.', confidence: 'guess', via: 'extension' });
    }
    const cat = getCatalog();
    if (nameExt && cat) {
      const t = cat.byExt[String(nameExt || '').toLowerCase()] || cat.byExt[ne];
      let g = null;
      if (t && t.how === 'name') g = { ext: t.ext, mime: t.mime, kind: t.kind, name: t.name, note: t.note };
      else if (t && t.how === 'alias' && t.aliasOf) {
        const c = cat.byExt[t.aliasOf];
        if (c && c.how !== 'alias') g = { ext: c.ext, mime: c.mime, kind: c.kind, name: t.name, note: t.note || c.note };
      }
      if (g) {
        return finish({ ext: g.ext, mime: g.mime || 'application/octet-stream', kind: g.kind || 'other', family: g.name, desc: g.note || ('No byte signature is known for ' + g.name + '. The name is the only clue.'), evidence: 'No signature found; the name ends in .' + nameExt + '. The bytes do not prove this.', confidence: 'guess', via: 'extension' });
      }
    }
    if (nameExt && TEXT_EXTS.has(ne)) {
      // text name, but the bytes did not read as text
      const out = finish({ ext: '', mime: 'application/octet-stream', kind: 'other', family: 'Unknown binary data', desc: 'The name ends in .' + nameExt + ', which is a text type, but the bytes are not readable text', evidence: 'No known signature; the bytes look binary (control bytes or NUL bytes)', confidence: 'guess', via: 'fallback' });
      out.nameMatches = false;
      out.mismatch = true;
      return out;
    }

    // 6. Unknown
    return finish({ ext: '', mime: 'application/octet-stream', kind: 'other', family: 'Unknown data', desc: 'No known signature in these bytes. It may be raw data, an uncommon format, or a damaged file.', evidence: 'No known signature in the first bytes; the bytes look binary', confidence: 'guess', via: 'fallback' });
  }

  function encName(enc) { return enc === 'utf-8' ? 'UTF-8' : enc === 'utf-16le' ? 'UTF-16 LE' : enc === 'utf-16be' ? 'UTF-16 BE' : enc === 'windows-1252' ? 'Windows-1252' : enc; }

  /* Quick scan of local file headers, used when the caller has no entry list. */
  function quickZipNames(bytes, limit) {
    limit = limit || 400;
    const names = [];
    let off = 0;
    for (let k = 0; k < limit; k++) {
      if (off + 30 > bytes.length || !at(bytes, off, 'PK\x03\x04')) break;
      const flags = u16le(bytes, off + 6);
      const method = u16le(bytes, off + 8);
      const csize = u32le(bytes, off + 18);
      const nameLen = u16le(bytes, off + 26);
      const extraLen = u16le(bytes, off + 28);
      if (off + 30 + nameLen > bytes.length) break;
      let name = '';
      for (let i = 0; i < nameLen; i++) name += String.fromCharCode(bytes[off + 30 + i]);
      names.push(name);
      const dataStart = off + 30 + nameLen + extraLen + csize;
      if (flags & 0x08) {
        // Data descriptor follows: sizes were 0; find the next local header signature
        let next = dataStart;
        while (next + 4 <= bytes.length && !at(bytes, next, 'PK\x03\x04') && !at(bytes, next, 'PK\x01\x02')) next++;
        if (next + 4 > bytes.length || method > 8) break;
        off = next;
      } else {
        off = dataStart;
      }
      if (off >= bytes.length) break;
    }
    return names.length ? names : null;
  }

  const api = { identify, detectText, canonExt, extOf, matchesName, zipVerdict, quickZipNames, KINDS, TEXT_EXTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftIdentify = api;
})(typeof window !== 'undefined' ? window : globalThis);
