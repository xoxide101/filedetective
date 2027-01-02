# FileCraft — the file detective

![FileCraft showing a PDF in its Preview tab](docs/screenshot.png)

![The FileCraft extension list window](docs/types-list.png)

Open any file in the browser. FileCraft reads the bytes, not only the name.
It says what the file really is, shows its facts, checksums, strings, a preview
and a hex view, and converts it to a copy that is easy to use.

No account, no upload. The file detective stays in the browser on this
computer. **File library** has a built-in database in each browser by
default. An optional local Node server adds typed folder paths, OCR and
SQLite + FTS5 search (see [docs/CATALOG.md](docs/CATALOG.md)).
**Library mode** (the Library mode button) shelves music, movies, books, comics, magazines and newspapers, with its own reader and player (see [docs/LIBRARY.md](docs/LIBRARY.md)).
Every change FileCraft can make, as FROM → TO tables and limits before a run on
millions of files, is in [docs/CHANGES.md](docs/CHANGES.md).

**Build 162** · 327 unit tests pass (`npm test`). 682 extensions are listed; 610 are supported (checked with a made test file) and 72 are unsupported (name only, not checked with bytes yet). 407 rows show apps that open the file (from public file-format lists). The Extension list can make a file for every row in Case files: **Test file** on a supported row, **Sample** on a name-only row, or **Make test files (682)** for all 682 extensions.

Build 162: Stacks books stand on the shelf, 3× in the middle, then 2×, 1.5×, 1×.

Build 161 adds 🏛 Stacks: walk the shelf, search index cards, pull a book to read and it goes back.

Build 160 adds book Sections (Library › Sort › Section) over Library of Congress subjects and Dewey numbers.

Build 159: the Save List’s Text, ISBN & Dewey stage finds each book’s Dewey number too.

Build 158 adds a Lessons shelf (audio and video lessons for your books, set by hand).

Build 157 saves each book’s full wrap and details to ClipArtCraft (private).

Build 156 fills a book’s author, ISBN and Dewey number from the book itself and Open Library.

Build 155 maps only chosen share folders to the server (FILECRAFT_UNC_MAP).

Build 154 adds 📁 Browse the server… and takes \\server\share\folder paths on a NAS.

Build 153 can use one FileCraft server from several web servers: api.php passes the page’s calls to the server set in api.local.php (kept out of git).

Build 152 adds 🔗 Reconnect and 🔓 Allow folder access, so a recorded folder opens its files again after a reload.

Build 151 warns in the status line when FileCraft is open in more than one tab.

Build 150 adds Tree size: Folder view, File view and Types (space by extension) over every file in the database.

Build 149 joins Artwork, Readable and Text & ISBN to the Save List: all eight stages are checked.

Build 148 adds the Save List: each stage of a folder (files, Explorer, identify, duplicates, formats, artwork, readable, text) shows ✔ only after its check passes, and the stages run in order by themselves.

Build 147 keeps the outline on spines only.

Build 146 draws the spine outline artwork style: exactly 1 pixel round every letter, hard-edged, in the opposite colour, with bigger, bolder lettering.

Build 145 makes the opposite-colour outline on spine lettering clearly visible.

Build 144 knows every comic book archive: .cbz, .cbr, .cb7, .cbt and .cba.

Build 143 keeps the deep scan moving on a cloud drive: no reading file ends, and a slow file is left for later after 15 seconds.

Build 142 adds a permanent status line at the bottom and stops the duplicate check from holding up a folder recording.

Build 141 splits scanning in two: the file scan (every folder and file from the listing) is saved first, then the deep scan opens each file and can carry on after a reload. A folder recorded from the Explorer is never written to, and a Debug log button records what FileCraft did.

Build 140 shows every step of recording a folder in the case-files note, with Try again if it fails.

Build 139 records very large folders faster: only the first 64 KB of each file is read.

Build 138 keeps the link to the real folder when a folder dropped on a secure page is recorded, so its files open again after a reload.

Build 137 keeps the format chips to just the format and counts the files while a folder is recorded.

Build 136 records any folder held only by the open tab in the database on its own: small folders with copies of their files, very large ones as an index of every folder and file.

Build 135 shows the Library’s books straight away and looks for identical copies afterwards, in the background.

Build 134 clears the DRM marks saved before fonts stopped counting as DRM, and when a format will not open, the reader opens the same book in its other format (the PDF of a locked EPUB).

Build 133 records every folder added in the Explorer in the database in use, as an index of every folder and file (no bytes copied), so a collection far too big for Temp survives a reload and the File library, the Library and search all see the same files.

Build 132 asks CoverFind with the same settings as its own page (Amazon and Google Books left out unless ticked, 50%+ accuracy) and shows each CoverFind result under its real source, such as Papercut / PCL, at the top.

Build 131 stops calling scrambled fonts DRM: DRM-free shops such as Fanatical scramble embedded fonts to the IDPF standard, and only locked pages or pictures count now. Format chips show on real covers, the DRM check runs only for cards on screen, dragging a large collection in on a plain-http server no longer copies every book into the browser, a cut-short EPUB opens as far as it goes and says so, and results-page sites without FileCraft’s server are skipped quietly.

Build 130 gives each book one Library card. The EPUB and the PDF (or comic and other formats) of the same title share a card, with a chip on the cover for each format; a chip opens that format. A format locked with DRM is never turned away: it stays on the shelf with a red circle and slash over its chip, as a problem to fix, and the card opens a format that reads. The DRM check now looks at the pages themselves, so a book that only kept left-over lock files reads as normal. A status bar at the bottom of the Library zooms the tiles like File Explorer (−, slider, +, Reset, or Ctrl + mouse wheel) and says how many fit per row.

Build 129 adds Select all and Unselect all above the sites in Find better art, so picking the one or two you need is two clicks.

Build 128 makes every site a ticked engine in Find better art. CoverFind’s artwork, real-spine and full-wrap searches are engines of their own, and every hand-search place, your own search sites included, has its results page read for pictures through FileCraft’s server. A site that refuses (many ask programs not to read their search pages) only adds a line to the problems list; the rest of the search carries on.

Build 127 joins Find better art to CoverFind, the search tool in fdcraft/tools. While `node coverfind-server.js` runs (address under “Your own keys”, default http://localhost:8737), one ticked engine asks every site CoverFind knows at once, also from the GitHub Pages copy. The Met’s open-access collection is searched too, every hand-search place CoverFind lists is in the links, and an Accuracy filter hides weak matches.

Build 126 adds the shops to Find better art, and every engine starts ticked. Papercut / PCL’s store (the Complete Manual magazines sold in many bundles) answers the page directly, so it works everywhere, GitHub Pages included. Papercut on Pocketmags, Pocketmags, Barnes & Noble, Amazon and OverDrive / Libby do not answer web pages, so they go through FileCraft’s own server on your computer (`npm run library`); without it they say so. Results whose names carry many extra words now rank below closer ones. When a book’s front cover was attached or found (so it is not inside the file), the reader shows it as page 1 in front of the PDF or comic, at the size of the pages, and covers are kept sharp up to 2400 px.

Build 125 keeps one set of files on every side of FileCraft. Every File library source now shows in the Explorer as a folder with the folder structure it was added with. These are links to the same files, not copies, and they follow sources being added or removed. The Library’s Add folder and Add files save into the File library as well, so whatever you add anywhere shows everywhere. You can also drop a picture straight onto a Library card to make it that book’s front cover (marked Attached), and a PDF or comic cover is now drawn at the same size as the first page you read.

Build 124 gives spine lettering a fine outline in the opposite colour: white letters get a thin black outline, black letters a thin white one, so a title reads on any spine art. The Outline tick beside Spines turns it off; it is on by default.

Build 123 makes dialogs and the reader behave like windows. The title bar has — minimise, ▢ maximise and ✕ close at the top right, the dialog’s own buttons (such as Skip in Find better art) sit beside the title, and the bar stays at the top while you scroll. A minimised window waits at the bottom left and comes back exactly where you were. The reader’s top bar carries the book’s own actions (the same as its ⋯ menu), its bottom bar has First page and a Go to box, and an EPUB cover now fills the same page as the text.

Build 122 reads book file names more carefully. "Title - Second Edition" (or 3rd Edition, Volume 2, Revised…) keeps the edition as part of the title instead of taking the title as the author. The part on either side of " - " is taken as the author only when it looks like a person’s name, so "Stephen King - Carrie" and "Dune - Frank Herbert" both come out right. A book whose own file gives no usable cover (a PDF that opens on a text page) shows the cover of the same book in another format, such as its EPUB. Press Rescan on a source to read its names again.

Build 121 fills in the spine and back of a book that has only its front. A paperback’s cover is one sheet folded round the spine, so the front’s left edge (its 3 leftmost pixel columns, after any white scan margin) is stretched across the spine and the back, with a soft shade at the fold. Shelf spines use it too, with the title in black or white, whichever reads better. A real spine or back picture always replaces it, and Export for ABDGCraft sends these faces with the author, year and binding.

Build 120 makes folder scans easy to follow and hard to lose. Adding a folder and pressing **Rescan** both show progress in the bar at the bottom of the page; hover it for the step, files done of the total, folders, the file being read, speed, time left and the list of anything that could not be read. A scan saves what it has read every few seconds, so a reload or crash no longer loses it: Rescan carries on and only reads files that are new or changed. A folder that cannot be read (a cloud drive folder still syncing, for example) is listed and the scan goes on. A chosen folder is indexed first; copies of its files go into browser storage only when there is room, otherwise the source says to use Link folder so Rescan reads it from disk. The source card shows the last scan in one line, with the details in its hover tip.

Build 119 adds real book spines and full wraps to Find artwork: two new ticked sources search Wikimedia Commons’ spine and dust-jacket categories, put whole wraps first, and mark free (public-domain or CC0) pictures. Picking a full wrap cuts it into back, spine and front; a flat jacket’s flaps are measured and left off. Museum art from the Art Institute of Chicago and the Cleveland Museum of Art can be ticked too. A book’s case now has a **Binding** list: hardback, or paperback in pocket, trade and the usual computer-book trims (178 × 233 to 203 × 254 mm). A paperback is one card cover cut flush with the pages, so its spine is thinner and the wrap cuts follow.

Build 118 adds Dewey Decimal numbers. Choose **Dewey number** in the Library's sort list to browse by class (000–900). A number comes from the file's own details, from an ISBN lookup you start (only the ISBN is sent, to openlibrary.org, and to the Library of Congress through the local server), from your typing (⋯ → Dewey number…), or from a guess that is labelled as one. No file is renamed or moved.

Build 117 sorts the Library the way a catalogue does: The, A and An are skipped (the word list is yours to edit), authors go surname first, ⇅ reverses, and a #, 0–9, A–Z bar jumps to a letter.

Build 116 adds **Find better art** on each item and on a shelf, for covers that are made up or of unknown origin. Auto-pick is off until you tick it, picks only exact matches, and can be undone.

Build 115 adds **Undo history** (top bar): every rename, move and tag save on your disk can be undone later, also after a reload.

Build 114 makes History search find **name hits** for non-text files too: every scanned file in an allowed remembered folder matches by name and path (PDF, Office, pictures, audio), and text files still match on content. Non-text hits show "name only" and the counts of the folder that holds them. Before, only text files were file hits.

Build 113 adds **folder cover thumbnails**, fixes the clipped Library folder card counts, and adds counts to History search hits. The folder header shows up to 8 cover thumbnails: folder image files (`cover.jpg`, `folder.jpg`, …) and the covers inside its audio files; a click picks the folder cover for this browser (no file is changed). Folder image covers now show in FileCraft for the first time (before, only covers inside audio files did). **Scan more cover files** stays visible when a cover is found. History search lists matching folders with their item counts and an **Open folder** button, and file hits show the counts of the folder that holds them; the result line shows folder and file counts. Library folder card count lines wrap to the next line instead of being cut off, and Library search shows the number of matches.

Build 112 makes the **Spines** view readable: titles on two lines, a format label (PDF, EPUB and so on) at the foot of every spine, and one spine for the same title in different formats.

Build 111 marks every Library cover **Original**, **Found**, **Attached**, **Generated** or **Unknown**, and lets you filter, sort and correct it. A book whose first page is only text now gets a made cover instead, with **Use the page anyway**.

Build 110 adds **Find artwork** and **Find missing covers…** in the Library: one search over Open Library, iTunes, Internet Archive, Wikimedia Commons, Google Books, Cover Art Archive, Openverse, Discogs and TMDB, shown by source with filters, for you to pick from. You can add your own search sites and drag or paste a picture. It sends only the words you see to the ticked sites, when you press Search. With the local server it also reads pictures from a page you name and searches Deezer. Keys are optional and stay in your browser; Google Books often refuses searches without one.

Build 109 adds **Organize music…**: choose your music folder, create the layout, and sort and rename releases into it with your own naming formats, a preview first and **Undo last run** afterwards. Writing to disk needs Chrome or Edge on `https` or `localhost`; other browsers show the preview only. Book items now list cover and binding source links, each marked *free/public domain*, *check licence* or *paid/reference only*.

Build 108 adds **item counts** per directory, per folder tree and per album. Folder rows, folder headers and the Album names dialog show items in that folder (files and folders), and the total in its folder tree when subfolders are loaded (a `+` marks an unknown part). The folder header also shows the audio count; Library folder cards show items in the tree; album facts show tracks and items. Counts come from the loaded folder tree or the known counts of a picked folder; nothing is read from disk again.

Build 107 adds **name-only samples** for the 72 unsupported extensions, a **Sample** button on each name-only row, and **Make test files (682)** (610 test files and 72 name-only samples). ZIP package samples were fixed so they open in real readers and apps: DOCX, XLSX and PPTX (and their template and macro alias names, with matching content types), ODT, ODS, ODP, ODG, EPUB, IBOOKS, CBZ, ORA and KRA hold the parts their readers expect. A name-only sample stays **Name only**; it is a small binary file for testing and for apps that open the type.

Build 106 adds **Library mode**: shelves for music, video, books, comics, magazines and newspapers, a built-in reader and player, and a **Library view** that shows what is selected in the file list. The phone or browser Back button closes the reader, and **Play album** plays a folder's tracks in order. The Library view previews the selected item, and File details has a **Read** tab for books and comics. Nothing is uploaded.

## Run it

Static files, no build step and no dependencies:

```
cd apps/filecraft
python3 -m http.server 3000
```

Open `http://localhost:3000/`. Use a local server, not a double-click on
`index.html`: the PDF reader loads its worker from the page address.

### Run the file library (optional local server)

The **File library** works in the browser with no server: on first open it
makes its own Temp store in this browser, named after the browser and a unique
tag (for example `Temp — this browser (Chrome-DX97)`). The local server adds typed
folder paths, OCR and SQLite + FTS5 search, and needs Node 22.5 or newer (it
uses the built-in `node:sqlite`).

```
cd apps/filecraft
node server/server.js            # http://127.0.0.1:4318/
```

Press **File library** in the top bar. Scans read folders in place; folders
you drop in the browser are copied to `server/data/libraries/<slug>/files/`.
For OCR of pictures, install Tesseract or run `npm install` in `apps/filecraft`
(adds the optional `tesseract.js` package). OCR of scanned PDF pages also needs
Poppler's `pdftoppm`. Start options, limits and the SQLite + FTS5 design are in
[docs/CATALOG.md](docs/CATALOG.md).

## What it does

### 1. Detect the real type

FileCraft looks at signatures, container structure and text patterns, then
compares the result with the name:

- **Images:** PNG, JPEG, GIF, WebP, BMP, TIFF, ICO, SVG, AVIF, HEIC, PSD,
  DDS, EXR, XCF, JPEG 2000/XL, PNM, TGA (2.0 footer, else by name), JPEG Network
  Graphic (JNG), Photoshop PSB, Canon CRW, camera RAW (CR2, ORF, RAF, and
  NEF/ARW/PEF/3FR/DNG/IIQ from the TIFF Make or DNG tag), XPM, XBM, HDR, WBMP,
  and compressed SVG (SVGZ, by name).
- **Documents:** PDF, RTF, PostScript/EPS/PFA, DjVu, Word/Excel/PowerPoint (old
  and new), OpenDocument text, sheets and slides (also flat XML FODT/FODS/FODP),
  XPS, HTML, Markdown, XML (and RSS, Atom, OPML, KML, GPX, NZB, XSD, XSL), JSON,
  CSV/TSV, MHT/MHTML saved pages, AbiWord (ABW, plain XML or gzip), email
  (EML), contacts (VCF), calendar (ICS), and the 70+ reader formats of the
  bundled CraftWorks reader.
- **Ebooks and comics:** EPUB, MOBI/AZW, PalmDOC, CHM, LIT, CBZ.
- **Archives:** ZIP, GZIP, BZIP2, XZ, 7z, RAR, TAR, CAB, WIM, CPIO, ARJ, LZH/LHA,
  LZMA, PAR2, XAR, CRX, GEM, RPM, DEB-area archives, and ZIP packages (APK, AAR,
  XPI, IPA, APPX/MSIX, NUPKG, VSIX, WHL, EGG, KRA, ORA, 3MF, USDZ).
- **Audio and video:** MP3, WAV, FLAC, OGG/Opus, M4A, AAC, AC-3, DTS, WMA, ASF,
  AIFF, AMR, DSF, XM/IT/S3M/MOD music modules, TAK, TTA, OptimFROG, VOC, MIDI,
  MP4, F4V, MOV, MKV, WebM, AVI, DivX, FLV, MPEG (MPG, VOB, M2V), TS, MTS/M2TS,
  OGM, WTV, 3GP, SWF.
- **Fonts:** TTF, OTF, WOFF, WOFF2, TTC, EOT, PFB, PFA, PCF, FON, FNT, and AFM,
  BDF and SFD files from their text.
- **Programs:** Windows EXE/DLL (with machine type), EFI, MSI, SCR, OCX, DRV,
  SYS, FON; ELF (bits, byte order, machine), AppImage, .ko and .o objects;
  Mach-O and universal binaries, Java class (version), WebAssembly, Android DEX,
  Lua bytecode, Python bytecode (PYC).
- **Data and disks:** SQLite, Parquet, Avro, Arrow, Feather, HDF5, NetCDF, DBF,
  PCAP/PCAPNG, Torrent, PEM, CRT/CER/DER/P12/PFX certificates, JKS, KeePass
  KDBX, Access MDB/ACCDB, SQL Server MDF/LDF, SAS7BDAT, MATLAB MAT, FITS, LDIF,
  plists, Registry hives, PDB, ISO/UDF, VHD/VHDX, VMDK, QCOW2, DMG, NRG, E01,
  AFF.
- **Text:** UTF-8, UTF-16 LE/BE, Windows-1252 (best guess); JSON, HTML, SVG,
  XML, CSV/TSV (separator found from the text), shell/Python/JavaScript scripts
  with a `#!` line, source code by name (also Pascal, Fortran, COBOL, Ada, D and
  SystemVerilog from their text), and clear-text 3D/CAD models found by content
  (OBJ, STL, PLY, glTF, DAE, X3D, USDA, VRML, DXF, STEP, IGES).

If the name says one type and the bytes say another (for example `mystery.jpg`
that is really a PNG), FileCraft says so in red: **Name disagrees**.

A file with no known signature is still shown, with its entropy, strings, hex
and a Base64 copy. An extension that has no byte signature (`.cbr`, `.raw`, `.kfx`) is shown as
a guess marked **Name only**.

Build 2 adds more signatures (BMP, CUR, ICNS, PCX, QOI, MNG, WMF, EMF, JPEG
2000 codestream, GLB, X3F, RW2, WavPack, Monkey's Audio, Musepack, AU, CAF,
RealMedia, MXF, AAC, MPEG-TS/M2TS, VirtualBox VDI, ICC profiles, Canon CR3),
FictionBook (FB2), JSON lines, web app manifests, PostScript/EPS and more text
and code names. `.ts` is read as TypeScript when the bytes are text and as an
MPEG transport stream when the bytes are video.

Build 3 adds byte and text detection for 134 more names, so 457 of 491 are
checked and only 34 are name only: TGA 2.0 footer, PSB, JNG, CRW,
NEF/ARW/PEF/3FR/DNG, EOT, PFB, PFA, PCF, FON, PYC, EFI, MSI, SCR, OCX, DRV, SYS,
AppImage, .ko, .o, HWP, VOB, M2V, MTS, OGM, DivX, F4V, WTV, AC-3, DTS, DSF, XM,
IT, S3M, MOD, TAK, TTA, OptimFROG, VOC, LRF, ARJ, LZH/LHA, LZMA, PAR2, XAR, CRX,
GEM, E01, AFF, NRG, KDBX, JKS, MDB/ACCDB, MDF/LDF, SAS7BDAT, Feather, Arrow,
NetCDF, CRT/CER/DER/P12/PFX, MAT, DWG, 3DS, Blend, FBX, LWO, USD/USDZ, 3MF,
KRA/ORA, XPI, IPA, APPX/MSIX, NUPKG, VSIX, WHL, EGG, AAR; and from text: RSS,
Atom, OPML, KML, GPX, NZB, XSD, XSL, flat ODF, MHT/MHTML, glTF, OBJ, STL, PLY,
DAE, X3D, USDA, VRML, DXF, STEP, IGES, AFM, BDF, SFD, VMX, FITS, LDIF, XPM,
XBM, HDR. Krita (KRA) and OpenRaster (ORA) open as ZIP entry lists, like 3MF.
Name-assisted matches: ELF type 1 named `.ko` or `.o`; PE files named `.scr`,
.ocx`, `.drv` or `.sys`; `.vob`/`.m2v`/`.mts`/`.divx`/`.lha`/`.ldf`/`.msix` on
the right container; `.crt`/`.cer`/`.der`/`.p12`/`.pfx` on ASN.1 DER. EFI is
found from the PE subsystem alone (10–13).

Build 4 adds byte checks for 9 more names: DBF (dBASE header), WBMP (header
and pixel size), FNT (Windows bitmap font header), Phase One IIQ (TIFF Make
tag), plain AbiWord XML, and compressed data by name: SVGZ, compressed
AbiWord, and R data (.rdata, .rds, .orc in gzip, XZ, bzip2 or Zstandard).

Build 5 adds checks for 11 more names: Apple iWork packages found from their
ZIP entries (Pages: Index/Document.iwa, Numbers: Index/CalculationEngine.iwa,
Keynote: Index/Presentation.iwa or Index/Slide.iwa), iBooks (EPUB package with
the .ibooks name), ZPAQ (7kSt or zPQ), StuffIt SIT (SIT!) and SITX (StuffIt
header), and OpenPGP armor text (-----BEGIN PGP ...). Four checks use the name
with the bytes: Matroska audio (.mka over an EBML Matroska header), WPS Writer
(.wps over an OLE compound file), Sony SR2 (.sr2 over the TIFF Make tag SONY),
and SIT when a StuffIt header has a .sit name.
72 names are still name only: the 14 from before (com, rom, pfm, kfx, skp,
max, c4d, raw, img, ima, vmem, hdd, toast, br), 43 added in Build 9, 7 added in
Build 10, 7 added in Build 11 and 1 added in Build 12 (one). FileCraft has no
byte test for these yet, so it shows them as a guess marked **Name only**.

Build 8 adds 7 names from the GeeksforGeeks page [File Formats with Types and
Extensions](https://www.geeksforgeeks.org/techtips/list-of-file-formats/):
ASP and ASPX server pages (text with `<%` and an ASP or ASP.NET directive or
call), BinHex (HQX, text starting with the BinHex 4.0 line), ARC archive
(0x1A then a method byte 1–9), RealAudio (RA, `.ra` 0xFD), Sound audio (SND,
the AU `.snd` header picked by the `.snd` name) and Stata data (DTA,
`<stata_dta>`). 498 extensions are listed and 484 are supported.

Build 9 adds 67 names from the Wikipedia page [List of file formats](https://en.wikipedia.org/wiki/List_of_file_formats):
24 with a real check and 43 name only. New byte checks: Windows shortcut (LNK),
DICOM medical image (DCM, `DICM` at byte 128), ESRI Shapefile (SHP, `00 00 27
0A` and version 1000), Windows event log (EVTX, `ElfFile`), Outlook data files
(PST and OST, `!BDN`, picked by the name), animated cursor (ANI,
`RIFF....ACON`), SoundFont 2 bank (SF2, `RIFF....sfbk`), ICC colour profile
(ICM, the `.icm` name over `acsp`) and BAM alignment (gzip data with a `.bam`
name). New text checks: PuTTY private key (PPK), CUE sheet, Linux desktop entry,
Internet shortcut (URL), RIS bibliography, Quicken QIF, OFX (SGML or XML),
FASTA, FASTQ, Molfile (V2000), SAM, JSON-LD and JavaServer Pages (JSP, by a
JSP directive, a `java` page directive or the `.jsp` name; ASP and ASPX now
check JSP first). AutoHotkey, AppleScript, AutoIt, BASIC, ERB, Fortran `.for`
and `.f77` now count as code by name. 43 more names are name only, each with
an app and a next step: ace, alz, lz, lzo, pea, par, pkg, vpk, wad, ai, indd,
cdr, qxd, sla, vsdx, drawio, mpp, aup3, als, flp, ptx, rpp, braw, bik, aaf, 3dm,
3dxml, brep, amf, fcstd, catpart, dgn, dwf, abc, uasset, esp, esm, hdf, mxd,
kdb, dib, clip, aseprite. 565 extensions are listed and 508 are supported.

Build 10 adds 30 names from the Library of Congress page [Alphabetical List of
Format Descriptions](https://www.loc.gov/preservation/digital/formats/fdd/browse_list.shtml):
23 with a real check and 7 name only. New byte checks: DPX film frame
(`SDPX`/`XPDS`), E57 point cloud (`ASTM-E57` at byte 8), LAS point cloud
(`LASF`), Universal 3D (U3D, `U3D`), WOZ disk image (`WOZ1`/`WOZ2`), Apple II
flux image A2R (`A2R2`/`A2R3`), NSV video (`NSVf`), Shorten audio (`ajkg`), SPSS
data SAV (`$FL2@(#)`/`$FL3@(#)`), TNEF winmail.dat (78 9F 3E 22), GeoPackage
GPKG (SQLite with `GPKG` at byte 68), NetCDF CDF (the netCDF header with a
`.cdf` name), VRM avatar (GLB with a `.vrm` name), Minolta MRW (TIFF Make
MINOLTA with a `.mrw` name) and Excel XLSB (ZIP with `xl/workbook.bin`). JPX
is an alias of JPEG 2000 (JP2) and EMLX is an alias of EML. New text checks:
WARC (`WARC/1.0`), SAS XPORT (the SAS library header record), IFC (STEP text
with an IFC schema or the `.ifc` name), MusicXML (`score-partwise` or
`score-timewise` root), TTML, SMIL, MODS and MEI XML roots. 7 more names are
name only: dtb, fla, dv, adm, mxl, musx, mif, each with an app and a next
step. 595 extensions are listed and 531 are supported.

Build 11 adds 20 names from the file-extensions.org page [System
file](https://www.file-extensions.org/file-types/system-files): 13 with a real
check and 7 name only. New byte checks: classic Windows event log EVT (30 00 00
00 and `LfLe` at byte 4), Windows Prefetch PF (`SCCA` at byte 4), Windows
minidump MDMP (`MDMP`), heap dump HDMP (the same MDMP header with the `.hdmp`
name), kernel crash dump KDMP (`PAGEDU64`/`PAGEDUMP`), Windows Help HLP (`?_`
03 00), macOS bill of materials BOM (`BOMStore`), Vim swap file SWP (`b0VIM`),
Interface Builder NIB (binary plist `bplist00` with the `.nib` name), boot
configuration BCD and NT registry hive HIV (the `regf` hive header with the
`.bcd` or `.hiv` name), OLE type library TLB and Shell Scrap Object SHS (OLE
compound files with those names). 7 more names are name only: nls, mui, etl,
gadget, msc, vxd, cat, each with an app and a next step. 615 extensions are
listed and 544 are supported.

Build 12 moves to the other file-extensions.org [file-type
lists](https://www.file-extensions.org/file-types): 40 new names (39 with a
real check, 1 name only). New byte checks: Zeiss CZI microscopy image
(`ZISRAWFILE`), Nikon NRW, Samsung SRW, Epson ERF and Leica RWL (TIFF RAW
files that use the Make tag with the `.nrw`, `.srw`, `.erf` or `.rwl` name),
AMR-WB audio (`#!AMR-WB`), Dolby Digital Plus EAC3 (the AC-3 sync word with
the `.eac3` name), Amiga 8SVX (`FORM` + `8SVX`), RIFF MIDI RMID (`RIFF` +
`RMID`), IVF video (`DKIF`), Unix ar archive (`!<arch>`), Android App Bundle
AAB (ZIP with `BundleConfig.pb` and `AndroidManifest.xml`), Windows app bundle
APPXBUNDLE (ZIP with `AppxMetadata/AppxBundleManifest.xml`), NES ROM (`NES`
1A), Nintendo 64 ROM z64, v64 and n64 (the three byte orders), Amiga disk
image ADF (`DOS` 00), MAME disk image CHD (`MComprHD`), compressed ISO CSO
(`CISO` and header size 24 at byte 8) and Safari web link WEBLOC (binary plist
with the `.webloc` name). New text checks: VobSub index IDX, EPUB package OPF
(XML `package` with `unique-identifier` or the `idpf.org` namespace),
FictionBook 3 FB3 (`fictionbook.org` root), CloneCD control CCD
(`[CloneCD]`), Visio XML drawing, stencil and template VDX, VSX and VTX
(`VisioDocument` root; the name picks the row), and Mozilla address book MAB
(`<mdb:mork:z` header). New alias names: POTX, POTM, SLDX, SLDM and PPAM
(PowerPoint, as PPTX), XLAM (Excel add-in, as XLSX), ACCDA (Access, as ACCDB),
MDA and MDW (Access, as MDB), KF8 (Kindle, as MOBI) and VCARD (as VCF). One
more name is name only: one, Microsoft OneNote, with an app and a next step.
655 extensions are listed and 583 are supported.

Build 13 adds 27 more names from the same file-extensions.org file-type lists,
all with a real check. New byte checks: DSDIFF DSD audio DFF (`FRM8`), Amiga
DiskMasher DMS (`DMS!`), CAPS IPF disk image (`CAPS`), Apple II 2IMG disk image
(`2IMG`), ZX Spectrum tape TZX (`ZXTape!` 1A), Game Boy Advance ROM (Nintendo
logo at byte 4), ESRI Shapefile SHP (00 00 27 0A and version 1000 at byte 28)
and shape index SHX (the same header with the `.shx` name), KMZ map archive
(ZIP with a `.kml` file), QCOW v1 disk image (`QFI FB` and version 1 at byte
4), Windows split image SWM and ESD (the `MSWIM` header with those names),
Outlook template OFT (OLE with Outlook streams and the `.oft` name), Visio
stencil VSS and template VST (OLE with a `VisioDocument` stream and those
names), and four camera RAW files that use the TIFF Make tag with the `.kdc`,
`.dcr` (EASTMAN KODAK), `.mef` (Mamiya) or `.fff` (Hasselblad) name. New text
checks: Alcohol disc description MDS (`MEDIA DESCRIPTOR`), ASX playlist
(`<asx>` root), XSPF playlist (`<playlist>` root with the xspf.org namespace),
OpenStreetMap data (`<osm>` root), setup information INF (`[Version]` first
line and the `.inf` name), PKCS#7 bundle P7B (`BEGIN PKCS7` armor),
certificate request CSR (`BEGIN CERTIFICATE REQUEST` armor) and OpenPGP PGP
(PGP armor with the `.pgp` name). 682 extensions are listed and 610 are
supported.

Build 14 publishes FileCraft as a public GitHub repository and GitHub Pages
site: [github.com/xoxide101/filedetective](https://github.com/xoxide101/filedetective)
and [xoxide101.github.io/filedetective](https://xoxide101.github.io/filedetective/).
The page now has an inline SVG favicon (no more favicon 404), social preview
meta tags (`og:title`, `og:description`, `og:image`, `twitter:card`) and a
link to the source in the Extension list footer. The repository adds
`README.md` (public view), `LICENSE` (MIT), `.nojekyll`,
`docs/DEVELOPMENT.md` (this file) and the existing app files. 682 extensions
are listed and 610 are supported.

Build 15 fixes the ZIP preview for PDF files. Before, a PDF inside a ZIP showed
only a hex dump in the "press a file to look inside" view, while a JPG showed
its picture. Now the ZIP view draws the PDF with pdf.js (with Back/Next page
buttons and the page number) and the peek header has a **Save file** button
next to **Close**, so you can extract the file you are looking at. The table
Save buttons and "Unpack all files to a new ZIP" still work. Checked with a
real ZIP (`Letterhead_8-5x11.zip` with `Letterhead_8.5x11.pdf` and
`Letterhead_8.5x11.jpg`): the PDF peek shows "Page 1 of 1 · 58 KB" and the
page drawing; the JPG peek shows the 2625 × 3375 image; **Save file** gives a
byte-identical PDF and JPG; "Unpack all files" gives a ZIP with both files
byte-identical. 682 extensions are listed and 610 are supported.

Build 16 makes the HTML page preview look like the real page. Before, the
"Page" view ran the page through the clean-HTML filter, so its styles were
lost and it looked like plain text. Now **Page** shows the page in a sandboxed
frame with its own `<style>` blocks and inline styles kept, and pictures in
the file (for example data-URI images) show too. Scripts, iframes, forms,
meta-refresh, event handlers and `javascript:` links are removed before the
frame gets the page, and the frame has `sandbox=""`, so scripts cannot run and
forms cannot send. A style sheet or picture that points to the web loads from
the web (the note above the frame says so). The preview has three modes:
**Page** (styled), **Clean** (the old clean view: words, headings, lists,
tables and links only) and **Source**. The Convert tab has a new **Web page
with styles (.html)** copy (`name-safe.html`): same safe page, saved so you can
keep it. An HTML file inside a ZIP also shows as a page in the ZIP viewer,
next to **Save file**. Checked with a made page (`bakery.html`, 3.1 KB, with
an inline style block, a data-URI SVG picture, a form and a script that would
change the heading): the Page view shows the orange header, the two-column
hero, the bread picture and the table, and the heading stays "Sunny Bakery"
(the script did not run); Clean shows the plain page; the saved
`bakery-safe.html` has the styles and the input but no `<script>`, `<form>`,
`action` or event handler. 682 extensions are listed and 610 are supported.

Build 17 makes the wrong-name callout work for every listed format. Before,
the check used two fixed lists of extensions, so some names fell through with
"gives no clue" (for example an RSS feed named `.rss`, or JSON bytes named
`.html` said "the name agrees" because both were "text"). Now the check uses
the whole catalog: when the bytes prove one type and the name is another known
type, the file is marked **mislabeled** (and an alias name such as `.asc` or
`.emlx` still fits its type, and XML formats still accept `.xml`). The verdict
now also names the right extension ("Use the .png name."), the case list
shows **mislabeled** in red, the Overview name check says which extension the
bytes point to, and the verdict bar has a **Save as .png** button that saves a
copy with the right extension (the same copy as Convert -> "Save with the
right name"). `npm test` adds a test that gives PNG bytes every one of the 682
catalog names and asserts the wrong ones are flagged (all but `.png`, `.apng`
and the generic names `.bin`, `.dat` and so on, which stay "gives no clue").
682 extensions are listed and 610 are supported.

Build 18 adds a local file catalog and library. **File library** in the top
bar opens a new page with named sources (Documents, Google Drive or OneDrive
sync folders, another folder, or a folder dropped in the browser), a folder
tree that keeps the original structure, fast SQLite + FTS5 search over file
names, paths and extracted text, OCR text for pictures and scanned PDFs,
storage facts (largest files and duplicate groups), and JSONL/CSV export for
AI and search pipelines. A small Node server (`server/server.js`, built-in
`node:sqlite`, no server framework) runs next to the static page; when it is
not running, the library page shows setup steps and the rest of FileCraft
still works. Scans index folders in place. Dropped folders are copied under
`server/data/libraries/` so the tree and empty folders stay. Text comes from
the bundled CraftWorks reader and PDF.js, plus Tesseract (command line or the
optional `tesseract.js` package) for OCR. 682 extensions are listed and 610
are supported. Design notes and the later move to PostgreSQL/Meilisearch are
in `docs/CATALOG.md`.

Build 19 hides the two export links on the library page when the local server is not there (for example on GitHub Pages). Before, the offline setup card still showed **Export for AI (.jsonl)** and **CSV list**, and they led to a 404 on the static site. Now they only show when `/api/health` answers. 682 extensions are listed and 610 are supported.

Build 20 raises the ZIP entry preview limit from 8 MB to the same 200 MB per-entry
limit that Save and Unpack use. Before, pressing an entry larger than 8 MB
inside a ZIP showed "Entry is larger than the 8 MB safety limit." even though the
same entry could be saved. Now entries up to 200 MB open in the entry viewer:
text is cut at 200 KB for the preview, pictures and PDFs draw, and other types
show their first 512 bytes in hex. 682 extensions are listed and 610 are supported.

Build 21 opens dropped folders on the file detective. Before, dropping folders
from Documents (or any folder) added each folder as an **Empty file · 0 bytes**
entry in **Case files**. Now FileCraft reads the dropped folders and adds the
files inside them, with the folder path in the name (for example
`ansel/2026/notes.txt`). Empty folders are skipped, and a message says so when
no files are found. Up to 200 files are added from dropped folders in name
order; **File library** scans whole folders without that limit. 682 extensions
are listed and 610 are supported.

Build 22 makes dropped folders clickable in **Case files**. A dropped folder
shows as a folder row with the folder path. Press it to open the folder below
with its subfolders and files. Press a subfolder to go into it, press the path
at the top to go back, or press a file to inspect it. A file opened from a
folder joins **Case files** with its folder path. Empty folders show
`This folder is empty.`. Folders now load one level at a time instead of
flattening up to 200 files (Build 21), so there is no 200-file limit for
dropped folders. 682 extensions are listed and 610 are supported.

Build 23 turns **Case files** into a file tree. Folders open and close with a
twisty, and each file row shows a type chip, name, type, size and location.
The search box finds by name or path, and the type menu filters folders, PDF,
images, documents, spreadsheets, presentations, ebooks, comics, archives, text,
code, audio, video, fonts, messages, data and other. Pressing a previewable
file opens the **Preview** tab first. In Preview the report header is hidden,
the preview scales to fit the window, and the file data (file, type, size,
location, modified) sits below it. PDF pages fit both width and height.
Images, documents and ebooks fit the window. A ZIP, `.brush`, `.brushset` or
other ZIP archive shows a large centred preview picture (a picture named
preview, thumb, thumbnail, cover or brush is used first), with the file data
below it and the entry list after it. Archive types FileCraft cannot unpack
(RAR, 7z) show their type and file data. 682 extensions are listed and 610
are supported.

Build 24 adds separate **Open file** and **Open folder** choices. The top bar,
the start card and the file tabs each have both buttons. **Open folder** uses
the browser folder picker and adds the selected folder to the **Case files**
tree. The folder opens in the report, its subfolders and files expand in the
tree, and pressing a file opens it like a file from a dropped folder. The
folder stays in the browser; nothing is uploaded. 682 extensions are listed
and 610 are supported.

Build 25 shows archive types FileCraft cannot unpack (RAR, 7z and other
archives) on the **Preview** tab with a centred archive card: type chip,
family, name, size and a note that FileCraft cannot unpack it in the browser.
The file data row sits below. `.brush` and `.brushset` files now show their own
file type in the tree and the data row, for example
`BRUSH file · ZIP archive`, instead of only `ZIP archive`. 682 extensions are
listed and 610 are supported.

Build 26 fixes embedded pictures in EPUB books. The reader now loads the image
files from inside the EPUB and embeds them, so `<img>` pictures show. It also
adds a **Full path** row with a **Copy** button in the Overview identity card
and at the top of the Preview data row. **File** now shows only the file name,
and **Location** shows the folder path. Browsers do not give the real disk
path (for example `C:\Users\...`); **Full path** is the full path from the
opened folder or dropped folder root. For one file opened on its own, it is
only the file name. 682 extensions are listed and 610 are supported.

Build 27 adds named databases to the **File library**. The File library page
has a **Database** menu, a **New database** name box with **Create and use**
(called **Save and use** before Build 36), and **Remove current**. Each named database has its own SQLite file and its
own copied dropped folders: Default uses `<data>/catalog.db`, and a named
database uses `<data>/databases/<slug>/catalog.db`. The browser remembers the
selected database name and keeps using it until you change or remove it. If
that name is gone, the page falls back to Default. The Default database
cannot be removed. You cannot change or remove the current database while a
scan, OCR job or folder copy runs. 682 extensions are listed and 610 are
supported.

Build 28 adds **Rename current** to the database bar. It changes the name of
the selected named database, keeps the same database file and sources, and
refuses a name that is empty, too long, already used, or Default. Default
cannot be renamed.

Build 29 makes this a **Databases** section. Default holds everything. Make
a named database, then tick files or folders in one database (or right-click
a row) and store them in a 2nd or 3rd. The stored items become a pulled
source in that database: it keeps the picked folder tree, text and search.
Storing more items adds them to the same copy. Press **Pull again** on the
copy after a rescan in the first database. Each database keeps its own
sources. Google Drive now finds Windows drive-letter mounts such as
`G:\My Drive` and `G:\Shared drives`, and an unreadable root folder shows an
error instead of a ready source with zero files.

Build 30 makes **This browser** the default storage for the **File library**.
On first open, FileCraft makes a built-in Temp database named
`Temp — this browser (<Browser-TAG>)` (for example `Temp — this browser
(Chrome-DX97)`). The tag is unique to this browser and saved in it. **Save
now** saves the database, **Empty…** (was **Clear data**) removes its sources
and files and keeps the database, **Set as default**
makes the current database the default, and **Remove current** removes a
database that is not the default. Use **Local server** in the Storage row
when the Node server runs on the same address; switching modes keeps each
side separate. Browser storage is IndexedDB, not MySQL.

**Use…** (next to the Database list) lists every database with its source and
file counts and size, with `primary` (the Master DB) and `in use` tags. Each
other database has **Make primary** (make it the primary / Master DB without
switching) and **Use** (switch to it and show its files). A checkbox **Make the
database primary (Master DB)** (checked by default) gives **Use** the extra step
of making the chosen database primary; if it is cleared, **Use** only switches.
A database that is in use but not primary shows **Make primary** on its row.
The database in use opens again after a page refresh. The primary (Master DB)
is the database FileCraft opens when no database in use is saved; it changes
only with **Set as master**, **Make primary**, the Use checkbox or the folder
database found checkbox. Switching the Database list, **Use** with the box
clear, **Create and use** and closing the page do not change it.

**Link folder…** links a folder on disk and writes a database file inside it:
`FileCraft-<database>-<Browser-TAG>.filedb.json`. The file holds the folder
index for that browser database, including the size of every file and the
file count and total bytes of every folder. The file is written again after
every change (add, rescan, clean names, database rename, pulled copies and
**Save now**), so it needs no manual save. Another browser or another
database makes its own file and does not overwrite this one. **Add folder…**
loads a folder's files into the browser without a link and writes no file (the
files are kept in browser storage). **Choose folder…** and drop index the
folder in the browser for this session only and do not write a database file.
Chrome or Edge is needed for **Link folder…** to write the database file into
the folder. Browser mode reads names, types and plain text; it has no OCR and
no typed folder paths.

Build 31 makes the browser database file name exact for each browser and
database, so adding a shared folder in a second browser does not overwrite the
first browser's file. Opening a file from a copy pulled from another copy (a
3rd database) now follows the pull chain back to the original folder. In
browser mode, Store, Pull again, export, Rename current and Remove source work
too.

Build 32 adds **Database files…** and an **Analysis** tab to the File library.

**Database files…** lists folder database files and database copies. In browser
mode each database shows its saved folders with **Save file**, **Load from
file**, **Rename file** and **Delete file**; **Save copy** downloads a JSON copy
(`FileCraft-<slug>-<Browser-TAG>.master.filedb.json`) and **Load file as
database…** reads a `.filedb.json` file (a saved Master copy or a folder
database file) as a new database. To use, rename, remove or empty a database,
or to set the primary (Master DB), use the Databases row and the **Use…**
dialog. In Local server mode the window lists the SQLite databases on the
server with their folders, **Add folders…** and **New database with
folders…**.

The **Analysis** tab shows space use for the selected source or all sources:
size filters (min and max MB), older than days, extension list and exclude
name patterns; total size, file, folder and zero-byte counts; a treemap with
folder drill-down; a folder size tree with percent bars; file types and file
age breakdowns; largest and oldest files; snapshots with compare (From and To,
including Current) for added, removed, grown and smaller files; and
**Download HTML report**. TreeSize desktop features that need Windows admin
access (NTFS/MFT direct scan, shell integration, Recycle Bin, secure delete,
scheduled background scans or email) are not part of FileCraft.

Build 33 adds file-manager and quick-access features from RustyFiles and WinRust
to the File library.

- **Tabs:** New tab opens another tab. Switch tabs, pin a tab (★), rename a tab
  (double-click it) and drag tabs to reorder them. Tabs and Quick access pins
  stay after a reload, separate for each database and storage mode.
- **Quick access:** Pin folder adds the current source folder to the sidebar.
  Click a pin to open it; click × to remove it.
- **Quick search (Alt+Space or Ctrl+K):** a palette for files, sources, tabs
  and actions. `ext:pdf` and `kind:image` filter results. A sum such as `2+2*2`
  shows the result; Enter copies it. Up/Down moves, Enter runs, Esc closes.
- **Search operators:** the Search box and Search tab accept `ext:rs` and
  `kind:image` tokens.
- **Quick preview (DirectLook-style):** Preview, or Space on a focused file
  name, opens a preview card with facts, text and pictures. Arrow keys move to
  the previous or next file; Space or Esc closes it.
- **List and Grid views:** switch the file list between rows and cards. The
  choice stays after a reload.
- **Compare folders:** Compare… compares the current folder with another
  source and folder path. Files are marked different, left only, right only or
  same (times within 2 seconds count as the same). Select left differences
  selects those files for Store in another database.
- Existing FileCraft conversions, archive/PDF/media preview, hex, hashes, OCR,
  duplicates, snapshots and exports stay in place.

Desktop-only RustyFiles and WinRust features are not included: Windows shell,
taskbar, task manager and disk cleaner; Recycle Bin and secure delete; direct
NTFS/MFT scans; bulk rename or undo on disk; FTP, SFTP and cloud mounts; Ferry
device transfer, background services, scheduled scans and debloat.

Build 34 adds an HTTP download manager from HyperDownload to the File library.
It needs the local server. In browser mode the Downloads tab shows that the
local server is needed.

- **Downloads tab:** paste an http or https link, an optional file name and an
  optional expected SHA-256. Pick the server Downloads folder or a source root
  as the save folder.
- **Several connections:** a file uses up to the set number of Range
  connections (default 4, 1 to 8 in Download settings). Sites without Range
  support use one connection.
- **Pause and resume:** partial data stays in a hidden `.fcpart` file in the
  save folder. Paused downloads continue from the saved parts, also after a
  server restart. Cancel removes the partial file.
- **Queue and limits:** Download settings sets the download folder, how many
  downloads run at the same time (1 to 5, default 2) and connections per file.
- **Progress and checks:** the list shows status, a progress bar, size, speed,
  time left, connection count, save path and SHA-256. A file with a different
  SHA-256 than the expected value is marked as an error and stays on disk.
  Finished downloads into a source root are scanned into that source.
- **Actions:** Pause, Resume, Retry, Cancel and Remove record. A 404 or other
  site error shows the site message.
- HyperDownload torrents and magnet links, seeding, watch while downloading,
  the Chrome/Edge/Firefox extension, Windows startup and register, aria2
  JSON-RPC, the Windows player and Mark of the Web are not included. Existing
  FileCraft preview, conversion and archive features stay in place.

Build 35 adds first-run setup and databases built from folders.

- **First-run setup (local server):** when the File library opens in Local
  server mode for the first time and no database has sources yet, FileCraft
  adds **My Documents** (the Documents folder of the computer account that runs
  the server) to the Default database and starts the scan. A marker file
  `first-run.json` in the server data folder stops this from happening again
  after you remove sources. If no Documents folder exists, FileCraft says so
  and lets you add a folder.
- **New database with folders… (Database files, local server):** type a
  database name, then check the folders to include: Documents, OneDrive or
  Google Drive (their local synced folders on this computer), folders already
  used in other databases, or your own folder paths. The database is made, the
  folders become sources, and the scan starts. For example, one database can
  hold four QNAP shares, and another can hold OneDrive and Google Drive.
- **Add folders…:** each database card lists its folders with paths, file
  counts and sizes. Add folders… adds more folders to that database. A folder
  path that is already in the database is skipped.
- **Network storage:** QNAP and other NAS shares work as normal folder sources.
  On Windows, map a share to a drive letter (for example `Z:\share`) or type
  the network path (`\\QNAP\share`). On Linux or macOS, mount the share and
  type the mount path. FileCraft does not sign in to Google Drive or OneDrive;
  it uses their local synced folders.
- Browser mode is unchanged: it has no typed server paths or first-run scan.

Build 36 fixes a database mix-up in **This browser** mode. The button next to
**New database** is now **Create and use** (it was **Save and use**). It makes
a new, empty database and switches to it. The files you loaded stay in the
database you added them to: pick that database in the **Database** list to
see its files again. In browser mode, files you add save in this browser at
once, and the hint under the database row says so. **Save now** saves the
current database and its folder database files. To download a database file,
open **Database files…** and press **Save copy**.

Build 37 makes the database messages name the database you came from. When
**Create and use** makes a new database, the toast and the hint under the
database row name the earlier database, for example `"My browser
(Chrome-XXXX)" keeps its files; pick it in the Database list to see them.` If
the earlier database had no files, the message says it is still in the
Database list. The note goes away when you change database.

Build 38 connects the file detective page to the library database.

- A bar under the top bar on the file detective page shows the current
  library database, for example `Library database: "C38 Files" · this browser
  · 1 source · 2 files · 9 B · Case files are not saved here until you add
  them.` It has **Add folder to database…** (saves a folder's files into the
  current database, in this browser or on the local server) and **Open
  library**.
- **Case files** now says that it is for inspection only and that its files
  are not in a database. The hint on **Add folder…** says the same.
- Every folder view has an **Add folder to "<database>"** button. It saves
  all files in that folder (or the subfolder you are in) into the current
  database, shows progress in the bar, then updates the bar counts.
- The File library side names the target database: **Add a source to
  "<database>"**, the browser hint (`Saves into database "<database>" in this
  browser …`), the drop zone, the empty message (`No sources yet in
  "<database>" …`), and the toasts after **Add folder…**, **Choose folder…**
  or **Scan folder**. In **This browser** mode the duplicate **Choose
  folder…** button is hidden; the primary **Add folder…** button covers both
  cases. The **Name** box is now above **Add folder…**.
- Files added from either page go into the same current database.

Build 39 makes **Case files** a standard tree with right-click menus for the
databases and for temporary items.

- Click a row to check it. Click one row, then Ctrl+click (or Cmd+click, or
  Shift+click) another row to check the range from the first row to the second.
  The checkbox on each row checks or unchecks that one item (Build 60). The arrow
  keys move, expand and collapse. Right-click a row, or press the Menu key or
  Shift+F10, for its menu. Checked rows have a tinted background.
- Right-click a folder, a file, or several selected items: **Put in
  "<database>"** puts them in the active database, and **Put in "<other
  database>"** puts them in another database without switching the active
  database. Rows in the folder view have the same menu.
- **New database and put here…** asks for a name, makes the database, makes
  it active, and puts the selected items in it.
- Right-click the empty part of the sidebar, or press **Databases…** in the
  bar, to see the database in use (marked with a check) and all other
  databases, switch the active database, make a new database, put all temp
  items in the active database, or delete the temp items.
- Loaded case files are **Temp** until you put them in a database. A row shows
  a yellow **Temp** badge or a green **in "<database>"** badge, and the
  sidebar note and the bar count the temp items. Saved folders show **In
  "<database>"** in the folder view.
- Closing or reloading the tab asks the browser to confirm before it leaves
  while temp items are not in a database. **Delete temp items…** and **Clear
  all** ask first while temp items are there.
- The bar starts with `Active database: "<name>"` and shows the temp count.

Build 40 makes **Temp** stay in the browser and adds safe **Empty** actions.

- **Temp that stays.** Loaded case files (files and folders, from Open, drop
  or Try sample files) save in this browser at once in a Temp store
  (IndexedDB `filecraft-temp`). Close the tab or the site and open it again:
  Case files comes back with the same rows and badges. A folder is kept with
  its subfolders and files up to 4,000 files or 400 MB; a larger folder stays
  in the tab only and FileCraft says so. The browser database that used to be
  called `My browser (<TAG>)` is now `Temp — this browser (<TAG>)` and is the
  Temp store; it is no longer a target for **Put in**. The tab no longer asks
  before leaving while temp items exist.
- **Saved state stays too.** An item put in a named database keeps its green
  `in "<database>"` badge after a reload. **Remove from case files** (× or the
  row menu) deletes its Temp record; a saved copy in a database stays. **Clear
  all** asks first and keeps saved copies in their databases.
- **Empty a database.** In **Databases…**, **Empty "<database>"…** shows how
  many sources, files and bytes the database holds, with **Cancel**, **Save a
  copy first** (downloads `FileCraft-<slug>-<Browser-TAG>.master.filedb.json`)
  and **Empty "<database>"**. Empty removes the sources and files from the
  database; the database stays, folders and database files on disk do not
  change, and case files that were in it go back to **Temp**. In Local server
  mode the same dialog removes every source from that database.
- **Empty temp.** **Empty temp…** lists the temp items and offers **Cancel**,
  **Put all in "<database>" first** and **Empty temp**. The database menu shows
  the active database with its source and file counts, the other databases to
  switch to (also with counts), the Temp store line, **New database…**, the
  Empty actions and **Put temp items in "<database>"**. In the File library,
  **Clear data** is now **Empty…** and asks with the counts first.

Build 41 adds **Clean names**: English letters, safe characters and names inside ZIP archives.

- **Clean names…** (top bar, when Case files has items) opens a dialog that
  lists every name that will change: rows in Case files, files inside folders
  (for the new ZIP) and names inside ZIP archives. Pick **English letters**
  (pinyin for Chinese, romaji for Japanese, letter for letter for Cyrillic,
  Greek, Hebrew, Arabic, Korean, Hindi, Thai, Armenian and Georgian; works
  offline) or **English words** (the browser's built-in translator turns the
  name into English on this device; Chrome or Edge, and first use downloads a
  model). A browser without a built-in translator offers English letters only.
- **Safe names:** the extension stays. Characters that are not allowed in
  file names (`< > : " / \ | ? *`), control characters, hidden bidi and
  zero-width marks, emoji and other symbols are removed. Spaces collapse,
  trailing dots and spaces go, fullwidth letters become plain letters, and
  Windows reserved names (`CON`, `NUL`, `COM1`…) get a `_` in front. Anything
  the system changes ends with ` (FCCor)` as the last 7 characters before the
  extension or multi extension (`.tar.gz` and other tar formats), for example
  `bad name (FCCor).tar.gz`; duplicate names get ` (2)`, ` (3)` before the mark:
  `bad name (2) (FCCor).tar.gz`. With **Shorter names** on, long names stop at
  120 characters (extension kept), at the last space or hyphen when one is near
  the limit so no word is cut in two, and the row says
  `shortened to fit the 120-character limit`. With it off (the default), long
  names stay full and are cut only to fit the 255-character save limit; the row
  then says `shortened to fit the 255-character save limit`.
- **Rename in Case files** renames the rows in the list and their Temp
  records, so the new names come back after reload. Files and folders on disk
  keep their old names. **Save clean copies (ZIP)** saves one
  `clean-file-names.zip` with the same file contents under the new names.
  With **Also clean the names of files inside ZIP archives** on, each ZIP is
  rebuilt with clean entry names (up to the 512 MB unpack limit) and kept
  inside the new ZIP under its clean name; a locked archive is kept unchanged
  under the clean name. The new ZIP stops at 700 MB of files.
- **Convert tab:** a foreign or unsafe file name adds **Save a copy with a
  clean name** and, in Chrome or Edge, **Save a copy with an English name**. A
  ZIP with foreign or unsafe entry names adds **New ZIP with clean file
  names** and **New ZIP with English file names**. **Save** for one ZIP entry
  uses a clean name.
- English words use the browser's own translator on the name only. No file
  and no name goes to a server. Han characters use the Unicode Unihan data:
  pinyin for Chinese, Japanese on readings when the name has kana. A kanji
  can read differently in a real word (猫 is "neko", not "byou"), so look at
  the preview. Names inside ZIP files that sit inside folders are not
  changed.

Build 42 adds **Clean names in linked library folders** and reads **old ZIP entry names**.
- **Old ZIP names:** entry names without the UTF-8 flag are decoded as
  Shift-JIS (CP932), GBK, Big5 or EUC-KR when one of them gives the most likely
  text (common characters and expected scripts score higher; the lists are in
  `js/zip-legacy.js`). If none is likely, Windows-1252 is used as before. An
  old Japanese ZIP now shows `請求書 2024年3月.txt` and `写真/ファイル 1.txt`
  in the preview, Save and Convert tabs. Very short names that are valid in
  more than one encoding can still come out wrong.
- **Clean names… in the File library** (source bar, browser mode, linked
  folder source): the dialog lists the files in that source whose names will
  change, with English letters or English words (the browser's built-in
  translator on this device). Press **Rename N files**: the browser asks for
  permission to change files in the folder, then each file is moved to its new
  name (or, when the browser has no `move()`, copied as a whole and the old
  name removed) without reading the file into memory, so files over 4 GB rename
  on disk. ZIP archives whose entries change are still read, rebuilt and
  written. Subfolder names are renamed too (Build 71); a new name that would
  match a folder or file in the same folder gets ` (2)`. File contents stay
  the same, the database file in the folder is written again with the new
  paths, and the library rows show the new names.
  Server mode, pulled sources and session-only sources do not show the button.
- Files inside ZIP archives in a library source keep their entry names here.

Build 43 adds **What-is-where**: one case file or folder can be in several databases.
- **A chip for each database:** each put adds a stored copy in that database and
  a green `in "<database>"` chip on the row in the Case files tree, including
  files and subfolders inside a case folder (the folder view header shows
  `In "<database>"` pills for each database of that folder). A file in two databases shows two
  chips. Putting the same item in the same database again replaces that copy
  (the old source is deleted). The row shows `Temp` only when it is in no
  database.
- **Remove from "<DB>":** right-click a row for the new section
  `In databases · remove one stored copy` with `Remove from "<database>"`
  for each database of that row. It deletes only that stored copy from that
  database and takes off its chip; other copies stay. If the copy is already
  gone (deleted in the File library), the chip goes too.
- **Delete everywhere:** the Selection section of the row menu has
  `Delete everywhere` (asks first). For a case file or a case folder it removes
  the item from Case files and deletes its stored copies from every database.
  For a file or subfolder inside a case folder it deletes only the stored
  copies. Files and folders on disk do not change. Emptying a database removes
  its chips as well.
- **Older saved marks** (before Build 43, with no source id) are found in that
  database by item name (and by database name when the slug is missing). If two
  sources in that database have the same name, FileCraft asks you to remove the
  right one in the File library.

Build 44 adds a **Home** button in the top bar.
- **Home** returns to the start screen (the drop zone and the about panels).
  Case files, databases and saved copies stay as they are.
- When case files exist, the start screen shows **Case files (N)** to go back to
  the workspace. Opening a file or a folder, Try sample files, or Case files (N)
  opens the workspace again. From the File library, Home closes the library and
  shows the start screen.

Build 45 adds **Use this database** and goes to Home after it.
- In the File library, **Database files…** lists each database. The database in
  use has an `in use` tag; every other database has a **Use this database**
  button. Pressing it makes that database active, closes the File library and
  shows the Home screen with the new active database in the bar.
- In the Case files **Databases…** menu, the current database is marked `✓` and
  the others are in **Use this database · go to Home**: `Use "<name>" · N
  sources · M files`. Pressing one makes it active and shows the Home screen.

Build 46 adds a **database menu on the main page**.
- The bar on the Home screen and in the Case files workspace has a `Database`
  drop-down list with every database, Temp included. Pick one to make it the
  active database at once: the bar text and the chips stay in place, and the
  page does not change (Home stays Home; the workspace stays the workspace).
- **Databases…** next to it still has New database…, Empty, Put temp items in
  and the Use this database items.

Build 47 adds **file explorer tools** to the File library Browse view.
- **Back, Forward and Up** buttons next to the folder path, with Alt+Left,
  Alt+Right and Alt+Up. Back and Forward step through the folders you visited
  in this source; Up goes to the parent folder.
- **Filter in this folder**: type part of a name to show only the files and
  folders in this folder that match. Esc clears the filter. The count line
  shows `filter "<text>": N of M shown` and a no-match message when nothing
  matches.
- **Sort this folder**: Name A–Z, Name Z–A, Largest first, Smallest first,
  Newest first, Oldest first or Type. Folders come first (Name Z–A reverses
  them). The choice is kept in this browser. Browser mode and Local server
  mode both sort on the index, so Load more keeps the same order.
- **Selection**: Select all shown (or Ctrl+A / Cmd+A) selects every file and
  folder in the view (after the filter); Shift+click a check box selects or
  clears the range from the last one; Esc clears the selection. The selection
  bar still stores the selection in another database.
- **Double-click** a folder row to go into it, or a file row to open it in
  FileCraft.

Build 48 keeps the browser database in step with the browser session
(browser mode only).
- **Browser open**: FileCraft starts with the **Master DB** (the database with
  the `MASTER DB` tag, set with **Set as master**) as the active database.
- **Browser close**: the database in use when the page closes (or reloads)
  becomes the Master DB. The next browser open starts with it. The Database
  list, the Database files menu and **Set as master** show the change.
- The built-in Temp store is the Master DB until you set another database.

Build 49 improves old ZIP entry names and cleans names inside ZIP archives in the File library.
- **Short old ZIP names:** common characters now score higher than rare ones (by their
  place in the common-character lists), so a single Korean syllable like `차.txt` stays
  Korean and a half-width katakana name like `ｶﾀｶﾅ.txt` stays katakana. One encoding is
  chosen for the whole archive, so a short name that fits more than one encoding follows
  the other names in its archive (for example `뭐.txt` or `独独.txt` in an archive with
  other names in the same encoding). Bytes that also read as UTF-8 (GBK `小.txt` is D0 A1,
  UTF-8 for `С`) keep the legacy decode when the legacy text has common characters; UTF-8
  with a 3-byte character still wins. A lone short name that is valid in more than one
  encoding can still come out wrong (for example `独.txt` may read as `ｶﾀ.txt`).
- **Clean names inside ZIP archives** (File library, browser mode, linked folder source):
  the **Clean names…** dialog lists the `.zip` files in the folder and the entry names
  inside each one that will change, as `› old → new` rows under the archive row.
  **Rename N files** rewrites each such archive with the new entry names (UTF-8 flag set,
  deflate), keeps the entry contents, and writes it under its clean name (or the same
  name when only the names inside change). Password-protected archives, archives larger
  than 512 MB unpacked and archives that cannot be read keep their entry names, and the
  dialog says so. The 512 MB unpack and 200 MB entry limits are the same as Convert.

Build 53 makes every folder loadable in browser mode.
- Chromium's linked-folder picker (`showDirectoryPicker`) refuses Desktop, Documents,
  Downloads, the home folder and folders with system files with the dialog
  `Can't open this folder … it contains system files`. A page cannot override that
  browser dialog. FileCraft adds a picker that is not blocked.
- **Add folder…** (the main browser-mode button and the empty panel) now uses the
  browser folder chooser (`<input webkitdirectory>`). It opens Desktop, Documents,
  Downloads, the home folder and folders with system files, and loads every file it can
  read, hidden files and subfolders included. The files are kept in browser storage
  (IndexedDB), so **Open**, **Preview**, **Text** and **Rescan** work after a reload.
- **Link folder…** is the old linked picker: it keeps the folder linked on disk, writes a
  database file inside it and lets **Clean names** rename files there (the browser still
  blocks the folders above for linking). If the browser refuses a folder for linking, the
  panel and a toast tell you to use **Add folder…** instead, and a `SecurityError` or
  `NotAllowedError` opens the folder chooser at once. Closing the picker normally
  (`AbortError`) does nothing.
- Sources added with **Add folder…** or **Add files…** show `In this browser · files kept
  in browser storage` in the source bar.

Build 55 makes the database in use stay after a refresh, and adds **Use…**.
- The File library **DATABASES** row has a new **Use…** button. It opens the **Use database**
  dialog: every database is listed with its source count, file count and size, with
  `primary` (the Master DB) and `in use` tags. Each other database has **Make primary**
  (make it primary without switching) and **Use** (switch to it and open its files in the
  folder tree). The database in use but not primary shows **Make primary** on its row.
- The dialog has a checkbox **Make the database primary (Master DB)** (checked by default).
  With it, **Use** also makes the chosen database primary; clear it to switch without
  changing the primary database. **Cancel**, Esc or a click outside closes the dialog.
- Using, creating or switching to a database in browser mode now makes it the primary
  (Master) database at once, and the database in use is saved as the database that opens
  after a page refresh (it still becomes primary when the page closes). A refresh no longer
  falls back to an older Master DB when the page-close event does not run.
- The **Use this database** dialog for a folder database file has the same checkbox
  **Make "<database>" the primary (Master) database** (checked by default) on its options
  step, so the loaded source is still there after a refresh.

Build 92 adds Music library folder presets to the tag editor Folder templates list. The tree is `Music/<Lossless or Lossy>/<Category>/<Album Artist>/(<Year>) <Album>/<01> - <Title>.<ext>`. The categories under Lossless and Lossy are Discographies, Albums, Compilations, Soundtracks, Various Artists and Record Labels. **Various Artists** has no artist folder: `Music/<Lossless or Lossy>/Various Artists/(<Year>) <Album>/<01> - <Title>`. **Record Labels** uses the label: `Music/<Lossless or Lossy>/Record Labels/<Label>/(<Year>) <Album>/<01> - <Title>`. Under `Other` there are Live Recordings, Demos, Bootlegs, Radio Shows and Unsorted: `Music/Other/<Category>/<Album Artist>/(<Year>) <Album>/<01> - <Title>`. Track names are two digits, a dash, a space and the title (`01 - Track Title`). The old presets stay in the list. The `Music` folder is made inside the folder opened in the tag editor, so open the folder above `Music` (for example `/mnt/media/audio`), or change the mask to start with the folder you open.

Build 91 adds a Music folder layout preset to the tag editor Folder templates list: **Music / Lossless or Lossy / Album artist / (Year) - Album / Disc-Track Title** (mask `Music/%quality%/%albumartist%/(%year%) - %album%/%disc%-$num(%track%,2) %title%`). Files go to `Music/<Lossy or Lossless>/<Album Artist>/(<Year>) - <Album>/<Disc-Track#> <Title>`, for example `Music/Lossless/Sangatsu no Phantasia/(2020) - 四角運命/1-01 Koi wa Kirai.flac` or `Music/Lossy/The Weeknd/(2015) - Beauty Behind the Madness/1-07 Often.mp3`. The older preset without the `Music` folder stays for folders that are already inside Music.

Build 90 makes the album lookup search every source and ask which result to use. In the Overview card **Look up album** and in the Album names dialog **Look up** now use the new default source **All sources (MusicBrainz, iTunes, Discogs)**: FileCraft searches MusicBrainz, iTunes and Discogs together, merges the results (each one tagged with its source) and opens the dialog **What do you want to use?**. The dialog lists every result with its source pill and a **Use this result** button; a picked result sets the album name, the album artist, the label, the record number, the year and the release type, while the local track title and track number stay. **Keep the names I have** closes the dialog with no change. Discogs needs the user's free personal token: without a token Discogs is skipped and a note says so. A source that fails (for example MusicBrainz busy or unreachable) adds its own note and does not stop the other sources. Results from all sources stay in the card with **Use this result** and an **In use** pill for the result in use, and the Overview card Album name and Track name rows show the picked result. The other source choices (MusicBrainz, iTunes, Discogs, MusicBrainz then iTunes, Auto) stay in the Source list. **Look up all** in the Album names dialog searches all sources for each item without opening the picker for every item.

Build 89 raises the MusicBrainz busy retry from 4 to 6 tries with growing waits, because the live MusicBrainz search answered HTTP 503 four times in a row from this VM. After each 503 FileCraft waits the larger of the Retry-After time and 0.8 s, 1.6 s, 2.4 s, 3.2 s, 4 s (at most 6 s). The rest stays as in Build 88: a clear busy message after the last 503, no retry for a 500 error, and a 404 still says there is no release.

Build 88 and 89 make MusicBrainz lookups handle “busy” answers. MusicBrainz answers HTTP 503 with a Retry-After header when its search servers are under load (the JSON says “The MusicBrainz web server is currently busy”). FileCraft waits for the larger of the Retry-After time and a growing wait (0.8 s, 1.6 s, 2.4 s, 3.2 s, 4 s; at most 6 s) and tries again, up to 6 tries, for the release search, release details and Amazon ASIN lookups. Build 89 raised the count from 4 tries with about 1 s between them, because the live MusicBrainz search answered 503 four times in a row from this VM. If all tries get 503, the message says **MusicBrainz is busy right now (HTTP 503). It usually works again after a short wait. Try again.** instead of the bare HTTP error. In the Album names dialog and the tag editor Cover panel, an Amazon ASIN lookup that stays busy shows the busy text and suggests pasting the Amazon cover image link instead. Other errors (for example HTTP 500) are not retried, and HTTP 404 still says there is no release.

Build 87 is a fix for the Explorer file tree. A folder row that is expanded and still reading its files now shows the files by itself when the read ends. This also works when another item is opened while the folder is still reading, when an expanded folder is drawn again, or after a reload. Before, the row could stay on “Reading folder…” until the folder was clicked. No new files or tests.

Build 86 adds Amazon links for tags and covers. A web page cannot read Amazon pages (they need a sign-in and block other sites), and Amazon’s old image-by-ASIN links now answer with a 1×1 pixel placeholder. So you open the album on Amazon in your tab and paste its link into FileCraft; FileCraft reads the ASIN (the 10-letter product id in the link), the words of a product link and image links on Amazon’s image hosts.
- **Tag fill from an Amazon link.** In the tag editor, **Fill from MusicBrainz…** has an **Amazon link** box: paste an Amazon album link or ASIN and select **Use link**. FileCraft reads the ASIN (and the link words, for example `Sangatsu-no-Phantasia-Albums` → `Sangatsu no Phantasia Albums`) and searches MusicBrainz with `asin:<ASIN>` first, then with the link words. The results, confirm table, **Fill cells** and **Save tags** work as before. An Amazon image link is refused here with a note: use the Cover panel.
- **Cover from an Amazon link.** In the tag editor Cover panel, **Amazon link…** opens a box: paste an Amazon image link (on the Amazon page, right-click the cover image and choose **Copy image address**) and select **Get cover** to load it as the pending cover; or paste an album link or ASIN and FileCraft looks the ASIN up on MusicBrainz and loads the front cover of that release from the Cover Art Archive. A 1×1 pixel placeholder or a non-image link is refused with a note. **Save tags** writes it after the usual confirm.
- **Album names: Amazon link…. ** Each item in the Album names dialog has **Amazon link…**: paste an album link or ASIN and FileCraft looks it up on MusicBrainz by ASIN (then by the link words), shows the item’s Amazon ASIN and link text, and the results with **Album cover…** as for a normal look up. Paste an Amazon image link instead and FileCraft opens the album cover picker for that one image; after the confirm it writes the image into every audio file of the folder, the same write and **Undo last** path as the Cover Art Archive picker.
- `js/albums.js` has `parseAmazon` (album, track, product, search and image links, `amazon.*` and `music.amazon.*` hosts, `m.media-amazon.com` / `images-*.amazon.com` image links, bare ASINs, `?asin=`) and `musicbrainzQuery` accepts `asin:`.

Build 85 adds MusicBrainz release fill, MusicBrainz IDs and sort names, a folder-wide AcoustID scan, WAV/AIFF/WMA tag writing, M4A label and record number, an album-level cover picker and functions in folder templates.
- **Fill from MusicBrainz…** The tag editor bar has **Fill from MusicBrainz…**: search a release by artist and album (only the search text goes to MusicBrainz), pick a release, and FileCraft loads the release and its tracks (`/ws/2/release/<id>` with recordings, artist credits, labels, genres, release groups and media). Tracks match to the files by track and disc number; files with no track number take the other tracks in release order. A preview table shows each file, the matched track and the cells that change. **Fill cells** puts title, artist, album artist, album, track, disc, year, label, record number, genre, the six MusicBrainz IDs and the four sort names into the cells. Nothing is written to files until Save tags.
- **MusicBrainz IDs and sort names.** The tag editor table has ten more cells: Track MBID, Release MBID, Release track MBID, Release group MBID, Artist MBID, Album artist MBID, Title sort, Artist sort, Album artist sort, Album sort (Label, Record number and Copyright are now in the table too, 24 cells in all, in a scrolling table). Formats: MP3 ID3v2 `TXXX` frames (`MusicBrainz Track Id`, `MusicBrainz Album Id`, `MusicBrainz Release Track Id`, `MusicBrainz Release Group Id`, `MusicBrainz Artist Id`, `MusicBrainz Album Artist Id`) and `TSOT`/`TSOP`/`TSO2`/`TSOA`; FLAC and Ogg `MUSICBRAINZ_TRACKID`, `MUSICBRAINZ_ALBUMID`, `MUSICBRAINZ_RELEASETRACKID`, `MUSICBRAINZ_RELEASEGROUPID`, `MUSICBRAINZ_ARTISTID`, `MUSICBRAINZ_ALBUMARTISTID`, `TITLESORT`, `ARTISTSORT`, `ALBUMARTISTSORT`, `ALBUMSORT`; MP4/M4A freeform `----` atoms (mean `com.apple.iTunes`) and `sonm`/`soar`/`soaa`/`soal`; WAV/AIFF through the ID3v2 tag; WMA through extended content descriptors. Other TXXX frames and freeform atoms stay.
- **Scan folder with AcoustID…** The tag editor bar has **Scan folder with AcoustID…**: after you confirm, FileCraft decodes each audio file, makes a Chromaprint fingerprint (the same WebAssembly module from the jsDelivr CDN, first use only) and sends only the fingerprint, the length and the key to acoustid.org, one file at a time, with progress and a **Stop scanning** button. The best match of each file fills title, artist, album, year and the MusicBrainz IDs (recording, release, release group, artists) when AcoustID gives them. The results list shows the matches as before; **Use these tags** fills the MusicBrainz IDs too. Nothing is written to files until Save tags.
- **WAV, AIFF and WMA tags.** WAV files get an ID3v2 tag in a `id3 ` RIFF chunk, AIFF files in an `ID3 ` FORM chunk (RIFF/FORM size and chunk padding updated, other chunks kept). WMA (ASF) files get the Content Description object (title, artist, copyright, comment), the Extended Content Description descriptors (`WM/AlbumTitle`, `WM/AlbumArtist`, `WM/ArtistSortOrder`, `WM/AlbumArtistSortOrder`, `WM/TitleSortOrder`, `WM/AlbumSortOrder`, `WM/Year`, `WM/Genre`, `WM/TrackNumber`, `WM/PartOfSet`, `WM/Composer`, `WM/Publisher`, `WM/CatalogNo`, `WM/BeatsPerMinute`, `MusicBrainz/... Id`), `WM/Picture` for the cover, and an updated header size, object count and File Properties file size; unknown objects and descriptors stay. Covers (read, set, remove) work in WAV, AIFF and WMA too. `js/albums.js` reads tags from WAV/AIFF ID3 chunks and WMA files.
- **M4A/MP4 label and record number.** Label and catno are written as freeform `----` atoms `LABEL` and `CATALOGNUMBER` and read back.
- **Album cover picker.** In the Album names dialog every MusicBrainz result has an **Album cover…** button. It loads the Cover Art Archive list of the release (`/release/<mbid>`) and shows each image (Front, Back, Booklet, others with their comment), a size list (250, 500 or 1200 px; a missing size falls back to the next larger or the full image) and a preview. After a second confirmation FileCraft downloads the chosen image and writes it into every audio file of that folder (`setCover`, tags stay), logs an undo step (`Album cover`) and reloads the folder. The same Undo last in the tag editor puts the old covers back. When the release has no cover art the dialog says so.
- **Folder template functions.** The Names from tags mask has Picard-style functions: `$if2(a,b,…)` first non-empty value (for example `$if2(%year%,Unknown Year)`), `$if(cond,then,else)` and `$ifnot(cond,then,else)` on a value or token, `$ifgt(a,b,then,else)` and `$ifeq(a,b,then,else)` compare two values; commas separate the parts. Two new presets make a `Disc 2+` folder only for disc 2 and up with `$ifgt(%disc%,1,Disc %disc%/,)`. Tokens for the MusicBrainz IDs and sort names work in masks too.
- **Notes.** `js/tagwrite.js`: 24 fields, TXXX/sort/freeform writers, `riffWrite` (WAV/AIFF), `writeAsf` (WMA), `maskFunctions`; `js/albums.js`: tag readers for the new formats and fields, `mbRelease`, `normalizeRelease`, `matchReleaseFiles`, `caaRelease`, `caaImageUrl`, `caaTypeLabel`, `sortName`; `test/tagwrite.test.js` has 30 tests, `test/albums.test.js` 32 tests. Tests: 169 pass.

Build 84 adds cover art (from a file and from the web), Ogg Vorbis/Opus tag writing, folder templates for sorting files into folders, duplicate finding, a library check and an undo log for tag saves and moves.
- **Undo last.** Every tag save and every file move (rename, folder template, duplicates) adds a step to an undo log in this browser (`IndexedDB filecraft-undo`, last 30 steps, with the folder handle). The tag editor bar has **Undo last (N)**. It asks first, then writes the old tags and cover back (or moves the files back to their old names and folders). The log stays after a page reload; undo needs edit access to the folder. Empty folders from a move can stay.
- **Sort into folders with a template.** A `/` in the **Names from tags** mask makes folders: each part is a folder name and the last part is the file name. The new **Folder templates…** list has ready-made orders: `Album artist / Album / Track - Title`, `Lossless or Lossy / Album artist / (Year) - Album / Disc-Track Title`, `Music / Lossless or Lossy / Album artist / (Year) - Album / Disc-Track Title` (added in Build 91), `Artist / (Year) - Album / Track - Title`, `Label / Album / Track - Title`, `Discography / Artist / (Year) - Album / Track Title` and `Artist - Album / Track - Title`. New tokens: `%quality%` (Lossless for FLAC, WAV, AIFF, APE and other lossless types; Lossy for MP3, M4A, Ogg, Opus and others), `%format%` (file type in capitals), `%label%`, `%catno%`. Empty tokens leave no empty brackets. The confirm list shows every old → new path with folders; after Yes FileCraft makes the folders and moves the files. It does not overwrite a file that is already there.
- **Find duplicates.** **Find duplicates…** hashes the audio bytes (MP3 ID3v2 and FLAC metadata are left out; MP4 and Ogg use the whole file) with SHA-256 and groups files with the same audio. Pick the copy to keep in each group (the default is a lossless file, then the largest); the others move into the folder `Duplicates` in that folder after you confirm. The move can be undone with Undo last.
- **Cover art.** Each row in the tag editor has a **Cover…** button that opens a cover panel: it shows the cover in the file, with **Choose image file…** (JPEG, PNG or GIF, up to 8 MB), **Find cover on the web**, **Remove cover**, **Keep the old cover** and **Close**. **Find cover on the web** searches with the album artist and album of the row (or artist and title) on MusicBrainz (Cover Art Archive front cover at 500 px) and falls back to the iTunes Search API (artwork at 500 x 500). Only the search text goes to those services; the image link goes from the browser to the image server. The new cover shows next to the cover on disk and is written into the file only when you select Save tags and confirm: MP3 (ID3v2 APIC), FLAC (PICTURE block), MP4/M4A (`covr`), Ogg Vorbis/Opus (`METADATA_BLOCK_PICTURE`). A new cover replaces the old one; saving tags keeps an existing cover.
- **Ogg Vorbis and Opus tags.** The tag editor writes tags into Ogg Vorbis and Opus files: it keeps the identification header (and the Vorbis setup header), rebuilds the comment header (Vorbis comments or `OpusTags`) with the old vendor text and comments that are not in the table, renumbers the audio pages and recomputes every Ogg CRC. The message shows `Ogg (Vorbis comments)`.
- **Library check.** **Library check…** reads the tag cells (also unsaved edits) and lists:
  - Albums first: for each album (album artist + album, or artist + album) it lists files with no album name, an album artist that differs or is missing, a year that differs or is missing, track numbers that are missing, used more than once or leave gaps, and files with no cover image (cover images are read for folders with up to 80 audio files).
  - One style for artist names: groups where `The X`, `X`, `X feat. Y`, `X & Y` and `X (feat. Y)` look like the same artist, with the count of each style.
  - Genres: every genre in the folder with its file count and files with no genre; a note when more than 5 genres are in use.
- **Notes.** `js/tagwrite.js` adds `writeOgg`, `writeId3Cover`, `writeFlacCover`, `writeMp4Cover`, `readCover`, `setCover`, `imageInfo`, `audioBytesForHash`, `moveFileInDir`, `qualityOf`; `namesFromMask` makes folders with `/`. `js/albums.js` adds `artwork` to iTunes candidates, `itunesArtwork`, `webCoverUrl` and `coverUrl(rel, size)`; `test/albums.test.js` has 28 tests, `test/tagwrite.test.js` 23 tests. Tests: 158 pass.

Build 83 adds a tag editor that writes tags into audio files, text functions and Actions, name masks, and AcoustID lookup.
- **Tag editor.** A folder header has a **Tag editor…** button. It opens a table with the audio files in the folder (up to 300) and editable cells: Title, Artist, Album artist, Album, Track, Disc, Year, Genre, Comment, Composer, BPM. Changed cells are marked. **Save tags…** lists every old → new value; only after you select **Yes, write tags to N files** does FileCraft rewrite the tags in the files on disk: MP3 (ID3v2.3/2.4), FLAC (Vorbis comments) and MP4/M4A (iTunes atoms). An empty cell removes that tag. Tags that are not in the table (cover pictures, MusicBrainz IDs and other frames, comments of other keys) are kept; the MP4 writer moves the `stco`/`co64` chunk offsets when `moov` is before `mdat`. Ogg/Opus and other formats show "Tag writing for Ogg and Opus files is not supported yet." There is no backup copy and no undo. Writing needs the folder handle with edit access (File System Access); a folder without it shows a note and does not save.
- **Functions and Actions.** In the tag editor, Function (Replace text, Replace with RegExp, Trim spaces, Case to UPPER/lower/Title/Sentence, Add text at the start/end) runs on all text fields or one field. **Add step** builds an ordered list; **Apply steps to cells** runs the steps on the cells (empty cells stay empty) and puts the results into the cells, ready for Save tags. **Save Action** stores the steps in this browser (`localStorage fc.tagActions.v1`, up to 40); **Load** and **Delete** work on the saved Action list.
- **Masks.** **Tags from names** fills cells from the file names with a mask such as `%artist% - %album% - %track% - %title%`. **Names from tags** makes new names from the cells with `%artist%`, `%albumartist%`, `%album%`, `%track%`, `%disc%`, `%year%`, `%title%`, `%genre%`, `%comment%`, `%composer%`, `%bpm%` and `$num(%track%,2)` padding; it lists old → new names and renames the files on disk only after you confirm. Names that do not match a read mask stay unchanged.
- **AcoustID.** **Save key** keeps an AcoustID application key (free key at acoustid.org/new-application) in this browser (`localStorage fc.acoustidKey.v1`). **AcoustID** on a row decodes the file in the browser (Web Audio), makes a Chromaprint fingerprint with `@unimusic/chromaprint` 0.1.4 (MIT) WebAssembly loaded from the jsDelivr CDN on first use (about 120 KB), and sends the fingerprint, the length and the key to the AcoustID API. Matches show score, title, artist, album and year, with **Use these tags** to put them into the cells. The audio is not uploaded.
- **Notes.** New `js/tagwrite.js` (`window.FileCraftTagWrite`): `editTags`, `writeId3`, `writeFlac`, `writeMp4`, `formatOf`, `applyFunction`, `applySteps`, `namesFromMask`, `tagsFromMask`, `FIELDS`, `FIELD_LABELS`. `test/tagwrite.test.js` has 12 tests. Tests: 146 pass.

Build 82 adds more lookup sources, cover art and audio tag columns.
- **Source menu.** The Album names dialog and the Album check card have a **Source** menu: **MusicBrainz, then iTunes** (default), **MusicBrainz**, **iTunes** or **Discogs (needs a token)**. The choice is saved in this browser (`localStorage fc.albumSource.v1`).
- **Discogs.** With **Discogs** selected, paste a free personal token (Discogs → Settings → Developers → Generate new token); **Save token** keeps it in this browser only (`localStorage fc.discogsToken.v1`). Look up asks the Discogs database search with artist and release title (or one text search), `type=release` and the token; candidates show album, artist, year, label, record number, format and the release type (EP, Single, Compilation). A missing token says so. A refused token shows that Discogs did not answer with browser access (Discogs sends no browser-access header on a refused token), so check the token.
- **Web search links.** Each row of the Album names dialog and the Album check card has **Search on the web** links: **Amazon**, **AllMusic**, **Discogs**, **freedb (gnudb)** and **MusicBrainz**. They open the search page in a new tab. A web page cannot read Amazon or AllMusic results. freedb closed in 2020; gnudb.org runs the freedb database.
- **Cover art.** A MusicBrainz candidate shows its front cover from the Cover Art Archive (`https://coverartarchive.org/release/<release id>/front-250`). A cover that does not load is hidden. Discogs and iTunes candidates show no cover.
- **Audio tags.** FileCraft reads **Composer**, **Comment** and **BPM** from ID3v2 (`TCOM`, `COMM`, `TBPM`), FLAC and Ogg (`COMPOSER`, `COMMENT`, `BPM`), MP4 (`©wrt`, `©cmt`, `tmpo`) and RIFF INFO (`IMUS`, `ICMT`, `IBPM`). The folder panel shows an **Audio tags** table for the audio files in the folder with the columns File, Title, Artist, Album artist, Album, Track, Disc, Year, Genre, Comment, Composer, BPM, Size and Modified. Tags are read from the first 512 KB of each file, once per folder, for up to 300 audio files; nothing is changed on disk. The Album check card also lists Comment, Composer and BPM tags.
- **Notes.** `js/albums.js` adds `webSearchLinks`, `coverUrl`, `discogsQuery`, `discogsCandidate` and the tag fields `comment`, `composer`, `bpm`; `lookup` takes `source` and `discogsToken`. `test/albums.test.js` has 27 tests. 682 extensions are listed and 610 are supported. Tests: 134 pass.

Build 81 keeps folder levels after a rename, shows levels in the Explorer tree, makes lookup level-aware, and raises name accuracy.
- **Keep levels after rename.** Folder levels are saved from the top folder of the Case files entry down (the same key in the Explorer tree and the Album names dialog), so a level set in one place shows in the other. When **Rename files on disk** renames a folder, its saved level and the levels of the folders below it move to the new name, also when two names swap.
- **Levels in the Explorer tree.** A folder with a set or guessed level shows a small chip in the Case files tree, search results, the folder panel and the folder header (solid = set, dashed = guessed). Press the chip for the **Folder level** dialog: set the level of that folder, see the levels above and the folder name it gives, and open **Album names…** for that folder. The **Close** button of the Album names and Folder level dialogs now closes the dialog.
- **Level-aware lookup.** **Look up** and **Look up all** add the release type of the folder level (EP, Single, Compilation) to the MusicBrainz query (`type:"EP"`). A candidate from MusicBrainz shows its release type in the name (`花 (EP) - A - (2021)`), and the comparison says **Type differs** when the level type does not match the MusicBrainz type (iTunes is not checked).
- **Accuracy.** Fullwidth punctuation (`？ ！ ： ／ ＊ ＜ ＞ ｜ ＂ ＼`) stays as written, so `TVアニメ「なぜ僕の世界を誰も覚えていないのか？」` keeps its `？` (before, it became `?` and was dropped). A TV tie-in name takes the song title from the last quotes: `TVアニメ「…」エンディングテーマ「途切れないで」` → `途切れないで` (also English Ending/Opening theme names). Japanese folder words set the level: シングル, エンディングテーマ, オープニングテーマ, 挿入歌, 主題歌 (Single), ミニアルバム (EP), コンピレーション, オムニバス, ベストアルバム, ベスト盤 (Compilation), ディスコグラフィ, ディスクN, アナログ, カセット, 8トラック. Japanese type words (シングル, ミニアルバム, コンピレーション) are stripped from names.
- **Notes.** `js/albums.js` adds `normalizeName`, `releaseTypeOf`, `renameLevels`; `musicbrainzQuery` takes `type`; `compare` adds a type check; `LEVELS` has short chip labels. `test/albums.test.js` has 22 tests. 682 extensions are listed and 610 are supported. Tests: 130 pass.

Build 80 adds **folder levels** (stages) to the Album names dialog, so you can tell FileCraft what a folder is and what is under it, and the names below use it.
- **Set the level of a folder.** In the **Album names…** dialog, **This folder is** sets the level of the folder in view, and **Inside** on each folder row sets the level of that subfolder. Levels: **Record label**, **Discography (artist)**, **Album**, **Album and tracks**, **Compilation**, **EP**, **Single**, **Tracks**, **Record (vinyl)**, **CD**, **8-track**, **Cassette** and **Other media**; **Auto (guess)** reads Discography, Compilation, EP, Single, CD, vinyl (`vinyl`, `LP`, `Record 1`), 8-track and Cassette from the folder name. The list is grouped: Above the releases (Record label, Discography), Releases (Album, Album and tracks, Compilation, EP, Single, Tracks) and Media (Record, CD, 8-track, Cassette, Other media). The bar says what the level means and what is inside; **Above** shows the levels of the folders above. Levels are saved in this browser per folder path (`localStorage` key `fc.albumLevels.v1`).
- **Names from the level above.** A **Record label** folder keeps its name and fills **Label** in the names below; a **Discography (artist)** folder is named `Artist - Discography` and fills **Artist**. An **Album**, **Album and tracks**, **Compilation**, **EP** or **Single** folder uses the record format `Label - Album - Artist - (Record Number) - (Year)` with the parts from above, and the release type in brackets after the album name for an EP, Single or Compilation (`Music - 花 (EP) - Sangatsu no Phantasia - (2021)`, `Music - 80s Hits (Compilation) - Various Artists`). A compilation keeps each track's own artist; the album name uses **Various Artists**. A folder whose name has an album and a year or record number (`四角運命 (2020)`) counts as a release even on Auto.
- **Tracks use the folder above.** Track files under an Album, EP, Single, Compilation, media folder or Tracks folder take the album, album artist, label, record number, year and release type from the level above: `01 - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) (2020) - コイワキライ (Extended Mix)`, `05 - 80s Hits (Compilation) - Other Band - Song`. A trailing `- Single` or `- EP` in a folder name is a type, not the artist.
- **Media folders.** A **Record (vinyl)**, **CD**, **8-track**, **Cassette** or **Other media** folder keeps a name that already says CD, Disc, Side, Record, tape, 8-track and so on (`CD1`); another name becomes `CD 1`, `Record 2`, `8-track 1` or `Cassette 1` (**Other media** keeps its name). The tracks inside use the album above; the disc number comes from the name (`CD2` → 2, `Side B` → 2).
- **Tracks folder.** A **Tracks** folder keeps its name and formats its tracks without an album (`01 - Song One`).
- **Rename preview, Copy all names and English.** **Rename preview…**, **Copy all names** and the per-row Album name and Track name use the level names. The Edit English fields also include **Label**; a shared English word for a label or artist typed once applies below too.
- **Notes.** Levels are saved in the browser only and are not written into files or folder names. `js/albums.js` adds `LEVELS`, `levelInfo`, `levelTag`, `isReleaseLevel`, `isMediaLevel`, `levelHasRelease`, `guessLevel`, `levelContext`, `resolveLevels`, `folderGuessWithContext`, `fileGuessWithContext`, `folderLevelName`, `albumNameFor` and `trackLevelName`; `formatAlbumName` and `formatTrackName` take `type` and `labelEn`, and `renameNameFor` uses the level names. `test/albums.test.js` has 18 tests. 682 extensions are listed and 610 are supported. Tests: 125 pass.

Build 79 adds a **History** page: FileCraft remembers the folders you drop and the documents you view, and you can open them again from their folder on disk and search their content.
- **Remembered folders.** Drag a folder into FileCraft (drop it on the window). FileCraft keeps the folder permission (a File System
  Access folder handle) and the list of documents in it (names, paths, sizes and modified times) in this browser
  (IndexedDB database `filecraft-browser`, store `historyFolders`). It does not keep copies of the documents for the history.
  A folder with the same name that is dropped again updates the list instead of making a second entry.
- **History dialog.** The top bar has a new **History** button. The dialog lists **Remembered folders** — each with its file
  count, when it was remembered, **Show documents** (the saved list of documents, each with **Open**), **Open folder**
  (opens the folder in the Explorer; files stay on disk and are read when opened), **Allow access** when content search
  needs permission again, and **Forget** (removes the remembered folder and its permission from this browser; the folder on
  disk is not changed) — and **Viewed documents**, newest first, with folder and path, when it was viewed and how many
  times, **Open**, **Remove** and **Clear viewed list**.
- **Viewed documents.** Every document shown in the Explorer is added to the viewed list. A file opened from a dropped or
  remembered folder keeps its folder and path, so **Open** reads it again from the folder on disk (`getFileHandle` through the
  saved folder handle and the browser asks for read access again when needed). A file added without a folder shows as
  **Added file** and opens from Temp (this browser) while it is still there.
- **Search names and content.** Type words in the History search box and press Enter or **Search**. FileCraft reads the
  remembered folders again from disk (only folders that already have read access) and searches file names, folder paths and
  the text of text-like files: `txt text md markdown csv tsv json jsonl xml html htm css scss js mjs cjs ts tsx jsx py rb php
  java c h cpp hpp cs go rs swift kt sh bash bat ps1 sql log ini cfg conf yaml yml toml env rst tex`. The first search in a
  folder reads up to 500 files, 32 MB of text and 2 MB for one file; later searches use that reading until **Read folders
  again**. Results show the folder, path, size and a text snippet with the match marked; **Open** opens the file from the
  folder on disk. PDF, Office files, pictures and other types are found by name only. A folder without read access still
  matches by name, and has an **Allow access** button to allow the content search.
- **Read only.** History never changes, moves or deletes files on disk. The folder permission and the lists stay in this
  browser; clearing site data or using another browser starts an empty history.
- **Notes.** `js/history.js` (`window.FileCraftHistory`) has the pure helpers `isTextName`, `tokens`, `dirsFromRels`,
  `snippet`, `searchDocs`, `mergeViews` and `when` (`test/history.test.js` has 4 tests). `js/catalog-browser.js` adds
  `histFolders`, `histFolderSave`, `histFolderRemove`, `histFolderPerm`, `histFolderHandle`, `histFolderFile`,
  `histFolderScan`, `histViews`, `histViewPut`, `histViewRemove` and `histViewsClear`; the browser database moves to
  version 3 with the stores `historyFolders` and `historyViews`. 682 extensions are listed and 610 are supported.
  Tests: 122 pass.

Build 78 shares English words across names, copies all combined names, and previews folder renames with a choice picker and a confirmation.
- **Share English words.** Type an English word in an **Edit English** field (Album, Artist or Title) in the **Album names…**
  dialog or the Album check card (Overview). The word is saved for the original text (for example `大遅刻` → `Great lateness`,
  `好弼` → `Kohitsuji`, `衝動買い` → `Impulse buy`; `localStorage` key `fc.albumEn.words.v1`), and every folder and file row
  with that same original text uses it at once: the Album name and Track name in brackets, the English meaning line and the
  lookup text change in all of them, also in other folders and after a page reload. Clear the field to remove the shared word;
  old per-name edits (`fc.albumEn.v1`) stay as a fallback when no shared word exists for that text.
- **Copy all names.** The top bar of the Album names dialog has **Copy all names**. It copies the combined name of every row
  in the dialog, one name on each line: the Album name for folders, the Track name for audio files (the Album name when a file
  has no track name). A toast gives the count.
- **Rename preview with a choice picker and a confirmation.** **Rename preview…** in the Album names dialog opens a tick list
  of the folder and file names that would change (`old name → new name`; folders use the Album name format, files use the
  Track name format with their extension, with `/ : * ? " < > |` replaced by `-`). **All** and **None** change all ticks, a
  count shows how many are selected, and **Next: confirm (N)** asks `Change N names on disk in "<folder>"?` with the list of
  names, **Back** (the ticks stay) and **Yes, rename N items**. Only then FileCraft renames the folders and files on disk and
  shows the **Rename result** (renamed rows with ✓, errors with ✗). A name already in use is an error and stays unchanged;
  names that are swapped or collide go through temporary names first. FileCraft then reads the folder again and the Album
  names dialog reopens with the new names.
- **Browsers and folders for renaming.** Renaming on disk needs the File System Access API in Chrome or Edge. A folder dropped
  in FileCraft keeps its folder handle, so **Rename preview…** works directly; a folder added with **Add folder…** (or the
  folder row `Album names…`) has no handle, so FileCraft opens the browser folder picker and asks you to pick the same folder
  again (a different folder name stops with a toast and nothing changes). A folder with no handle and a browser without the
  folder picker only gets the preview message; nothing on disk changes.
- **Notes.** Shared English words are saved in the browser only (`localStorage` key `fc.albumEn.words.v1`); they are not
  written into files or folder names. `js/albums.js` adds `safeDiskName`, `renameNameFor` and `renameEntriesInDir`
  (`test/albums.test.js` has 15 tests). 682 extensions are listed and 610 are supported. Tests: 118 pass.

Build 77 makes the English words editable, tightens the match label, and adds album folder browsing.
- **Edit English words.** In the Album check card (Overview) and in each row of the **Album names…** dialog, the English
  words for Album, Artist and Title are edit fields (a row "Edit English"). Type the English words you want (for example
  `好弼` → `Kohitsuji`, `大遅刻` → `Great lateness`). The Album name and Track name in brackets, the
  **English meaning** line and the lookup text change at once. Edited words are saved in this browser per original
  folder or file name, so they stay after a reload, and the name translator does not replace them. Clear a field to go
  back to the translator words.
- **Tighter match label.** **Matches** (green, **Best match** for the first result) is only shown when the album name
  and the artist name both match the lookup result. If the artist is not known (for example a folder-only name), the
  label is **Album name matches** (amber); **Artist name matches** (amber) when only the artist matches; **Likely
  match** (grey) when neither does. Full matches sort first, then partial matches, then the rest.
- **Browse album folders.** In the Album names dialog each folder row has an **Open folder** button. It opens that
  subfolder in the same dialog (the title shows the path, for example `Album names in "好弼 / 大遅刻"`), so you can go
  into an album folder and check its audio files. **← Up one folder** goes back. Lookup results and edited English
  words stay with each folder while the dialog is open.
- **Notes.** Edited English words are saved in the browser only (`localStorage` key `fc.albumEn.v1`); they are not
  written into the files or folder names. Kanji-only names are detected as Chinese by the name translator, so type the
  right English words when the meaning is wrong. `js/albums.js` `compare` returns `Matches` / `Album name matches` /
  `Artist name matches` / `Likely match`; `test/albums.test.js` has 13 tests. 682 extensions are listed and 610 are
  supported. Tests: 116 pass.

Build 76 adds **English meanings** to the album check, so a non-English album or track name can be looked up and used for the record formats.
- **English meaning button.** On the Overview tab of an audio file (Album check card) and on each row of the **Album names…**
  dialog, a new **English meaning** button asks the FileCraft name translator for the English meaning of the original
  album, artist and title (or folder name). It uses the browser built-in translator, or the free web translator (Google
  Translate, then MyMemory). Only the name text is sent.
- **English added in brackets.** The English meaning is added to the original name in brackets: `大遅刻 (Great moment)`,
  `好弼 (Very good)`, `衝動買い (impulse buy)`. The Album name and Track name rows show both names and have Copy buttons,
  for example `大遅刻 (Great moment) - 好弼 (Very good) - (ABCD-1234) - (2020)` and `03 - 大遅刻 (Great moment) - 好弼
  (Very good) - (ABCD-1234) (2020) - 衝動買い (impulse buy) (Extended Mix)`. An **English meaning** row lists the English
  words used (Album / Artist / Title).
- **Lookup uses the English words.** **Look up album**, **Look up** and **Look up all** get the English meaning first when
  the album, artist or title is not English, then search MusicBrainz (then the iTunes Search API) with the English words
  and compare the result against them. In the Overview card the Search box changes to the English words and you can edit
  it; text typed in the Search box is used as typed. If the translator does not answer, the lookup runs with the original
  name.
- **Notes.** The meaning comes from a machine translator, so a person's name can get a literal meaning (for example
  `好弼` → `Very good`); edit the Search box to use the right name. Kanji-only names are detected as Chinese by the name
  translator. `js/albums.js` adds `bilingual` and `withEnglish`; `formatAlbumName` and `formatTrackName` take `albumEn`,
  `artistEn`, `albumArtistEn` and `titleEn`. `test/albums.test.js` has 12 tests. 682 extensions are listed and 610 are
  supported. Tests: 115 pass.

Build 75 adds record-style **album and track name formats** and the fields they need (label, record number, version mix).
- **Album (record) name:** `Label - Album - Artist - (Record Number) - (Year)`. Missing parts are left out, for
  example `Sacra Music - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) - (2020)` or `Albums - Sangatsu no Phantasia - (2020)`.
- **Track name:** `01 - Album - Artist - (Record Number) (Year) - Track Name (Version Mix)`. The track number has 2 digits
  (`01 - 99`), or 3 digits (`001 - 999`) when the release has 100 or more tracks (or the track number itself is 100+).
  A trailing version or mix such as `(Extended Mix)`, `(Radio Edit)` or `(Club Mix)` is read from the title and written
  after the track name as `(Version Mix)`. Example:
  `01 - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) (2020) - Koi wa Kirai (Extended Mix)`.
- **New fields from tags and names.** Label and record number come from tags (ID3 `TPUB`/`TCOP`, Vorbis `LABEL`,
  `ORGANIZATION`, `PUBLISHER`, `CATALOGNUMBER`, `CATALOGID`, MP4 `©cpy`, WAV/AIFF `ICOP` copyright) and from names in
  the record format: folders `Label - Album - Artist - (CatNo) - (Year)` or `Album - Artist - (CatNo) - (Year)` and files
  `001 - Album - Artist - (CatNo) (Year) - Track Name (Mix)` or `01 - Album - Artist - Track Name`. A plain folder name
  (for example `Folder`) no longer overrides the album from the track file name. Old names such as
  `Artist - Album (Year)` and `01 - Artist - Title` still work.
- **Album check card.** Shows Label tag, Record number tag, Copyright tag, Label used, Record number used, Title used
  with its version mix, and the formatted **Album name** and **Track name**, each with a Copy button.
- **Lookup results.** Each result shows its album name in the record format (`Label - Album - Artist - (Record Number)
  - (Year)`, `Label - Album - Artist - (Year)` when the service has no record number) and, for a track file, a track
  name built from this file's track number, title and version mix with the result's album, artist, record number, year
  and track count. Buttons: **Copy album name**, **Copy track name**, **Open on MusicBrainz/iTunes**. Matching now
  checks label and record number too (`Label differs`, `Record number differs`); MusicBrainz gives the record number,
  the iTunes Search API gives the label from the copyright line. The folder **Album names…** dialog shows Album name
  and Track name for each row.
- `js/albums.js` adds `formatAlbumName`, `formatTrackName`, `splitVersion` and `trackPad` (`formatRelease` stays);
  `test/albums.test.js` has 11 tests. 682 extensions are listed and 610 are supported. Tests: 114 pass.

Build 74 makes **Empty temp** release Temp. Before, Empty temp cleared the data but Temp stayed the database in use and the primary (Master DB), and Temp cannot be removed, so new folders kept going into Temp; the only way out was to make a new database and use it.
- **Empty temp releases Temp.** In the Empty temp dialog, when Temp is the database in use or the primary (Master DB),
  the dialog says what happens next: FileCraft uses a named database and makes it the primary (Master DB). If named
  databases exist, a pick list shows which one (it prefers the primary, then a database with files); if none exists,
  a name box (default `My files`) makes a new database and uses it. After Empty temp, the toast names the database in
  use (`Emptied temp: … Temp is released: using "Home Test" now.`), Temp shows no `in use` or `primary` tag, and the
  bar shows the named database. Temp stays in the Database list as the empty `temp` store.
- **Empty temp cannot be held up by folder handles.** `clearData` now clears the browser Temp record and its stored
  bytes first. It then marks the database file in a linked folder as cleared only when access is already granted (no
  permission prompt, bounded to 1.5 s), so a folder handle or a pending permission prompt can no longer keep the
  Temp data in place.
- Build 73 album check stays the same. 682 extensions are listed and 610 are supported. Tests: 109 pass.

Build 73 adds an **album check** for audio files and folders: tags and name guesses, formatted release names, and an online lookup to double-check album names and information.
- **Album check for an audio file (Overview tab).** A new **Album check** card reads the audio tags in the file
  (ID3v2.2/2.3/2.4 and ID3v1, FLAC and Ogg Vorbis comments, MP4/M4A, WAV/AIFF INFO), guesses artist, album, title,
  year and track from the file name and its parent folder name (tags win; the card says where each value came from),
  and shows a formatted name `Artist - Album (Year)`. Press **Look up album** (or edit the search text first) to ask
  MusicBrainz, with the iTunes Search API as fallback. Results show `Artist - Album (Year)`, release type, tracks,
  formats, label, country, year and the match check against this file (`Best match`, `Matches`, `Album differs`,
  `Artist differs`, `Year differs`, with the two values shown), plus **Copy name** and **Open on MusicBrainz/iTunes**.
  Only the search text goes out; the file is not uploaded.
- **Album names in a folder (Case files folder panel).** A new **Album names…** button in a folder header opens a
  dialog with one row for each subfolder and audio file in that folder: the formatted guess from the name (and the
  audio tags for files, read from the first 1 MB), a **Look up** button on each row and **Look up all** (one request
  at a time, MusicBrainz spaced 1 second apart). Each row then shows the top results with the same match check.
  Folder-only guesses (no tags) show the formatted name for the folder name, and a discography folder such as
  `(三月のパンタシア) Sangatsu no Phantasia - Discography` looks up the artist name.
- **Formatting and helpers.** `js/albums.js` (`window.FileCraftAlbums`): `parseName`, `folderHint`, `guessHints`,
  `parseTags`, `formatRelease`, `compare`, `sameText`, `musicbrainzQuery` and `lookup` (fetch injectable for tests);
  new `test/albums.test.js` (6 tests).
- Build 72 resizable panel and tighter rows stay the same. 682 extensions are listed and 610 are supported.
  Tests: 109 pass.

Build 72 makes the Case files panel resizable and the Case files tree rows much tighter.
- **Resize the Case files panel.** A slim handle sits between the Case files panel and the file report. Drag it to
  set the panel width (200 to 900 px; the limit leaves room for the report). Double-click the handle to reset it to
  290 px, or focus it and press the Left/Right arrow keys (Shift for 40 px steps, Home to reset). The width is saved
  in this browser (`fc-side-w-v1`) and returns after a reload. On windows 920 px wide and narrower the panel stays
  full width and the handle is hidden. (`initSideResize`, `applySideWidth` in `js/app.js`; `--side-w` on `.fc-app`.)
- **Tighter tree rows.** Case files rows use smaller padding and gap, no space between rows, smaller text and
  metadata, a smaller type chip, twisty and check box, so more items fit on screen at once.
- Build 71 Clean names for folders stays the same. 682 extensions are listed and 610 are supported.
  Tests: 103 pass.

Build 71 lets Clean names rename folders too, in Case files and in linked File library folders on disk.
- **Folders inside case folders (Case files).** Clean names now lists the subfolders of each ticked folder that
  change in a new section `Folders inside — Case files and new ZIP (N)`, and **Rename in Case files** renames
  those subfolders in the Case files tree and in Temp: the folder name, its path, its child paths and opened
  entries change, and the folder panel header and breadcrumb show the new path. Subfolders follow their ticked
  root folder; untick the root to keep its subfolders. A clean folder whose subfolders change gets a tick box and
  shows `folders inside change`; it is ticked by default in English letters mode only. The new ZIP uses the same
  folder names. The earlier bug where a renamed folder inside a case folder kept its old path and header is fixed.
- **Folders on disk (File library, linked folder, browser mode).** The **Clean names…** dialog lists subfolders
  that change as `old/ → new/` rows (planned with `Names.planTree`, shared with Case files), and files inside
  them show their new paths. Ticked folders are renamed on disk with `move()` when the browser has it, or
  copied to the new name and the old folder removed; files then rename inside the renamed folders, ZIP archives
  are rebuilt with the new entry names, the stored paths and the database file in the folder are updated, and
  the toast counts folders and files. The source folder itself keeps its name.
- Build 70 Empty… for the Temp store stays the same. 682 extensions are listed and 610 are supported.
  Tests: 103 pass.

Build 70 fixes Empty… for the Temp store when Temp holds folder sources.
- **Empty temp clears folder sources too.** When Temp was the database in use and folders were added to it in the File
  library, Empty… opened the Empty temp dialog, but the dialog counted only temp case items. With no temp case items
  in Case files it said there was nothing to empty and showed no Empty button, so the Temp folder sources stayed.
  The dialog now also reads the Temp database counts from a fresh database list (sources, files, size), lists them,
  and shows Empty temp when Temp holds case items or folder sources. Empty temp removes the temp case items and
  empties the Temp database: the folder sources and their files go from this browser only, and files and folders
  on disk do not change. When emptying fails, the toast shows the error. (`openEmptyTempDialog` in `js/app.js`.)
- Build 69 Shorter names option and the (FCCor) mark stay the same. 682 extensions are listed and 610 are
  supported. Tests: 102 pass.

Build 69 adds a Shorter names option, and every name FileCraft changes ends with (FCCor) before the extension.
- **Shorter names option, off by default.** Clean names in Case files and in the File library dialog now has a
  **Shorter names** tick box. Off: a clean long name stays full, and a changed long name is cut only where it
  must be to fit a 255-character save limit (the row says `shortened to fit the 255-character save limit`).
  On: long names stop at 120 characters at the last space or hyphen, extension kept (the row says `shortened to
  fit the 120-character limit`). The tick is saved with the other Clean names choices (`short` in
  `fc-clean-prefs-v1`).
- **(FCCor) mark.** Every name the system changes ends with ` (FCCor)` as the last 7 characters before the
  extension or multi extension (.tar.gz, .tar.bz2, .tar.xz, .tar.zst, .tar.lz, .tar.lzma, .tar.z), for example
  `Отчёт.tar.xz` → `Otchyot (FCCor).tar.xz`. A name that needs no change stays the same, also when it already
  ends with ` (FCCor)`, so the mark is never added twice. Duplicate numbers go before the mark and the
  extension: `bad a (FCCor).tar.gz`, then `bad a (2) (FCCor).tar.gz`. Shortening, translation and
  unsafe-character removal all count as changes. `Names.cleanNameInfo`, `cleanPathInfo`, `englishNameInfo` and
  `englishPathInfo` return `{name|path, shortened, limit}`; `Names` also exports `SAVE_MAX_LEN` (255), `MARK`,
  `splitExtOf` and `withNumber`. The library rename check accepts marked names because a marked clean name stays
  the same.
- Build 68 Clean names memory and cut notes stay the same. 682 extensions are listed and 610 are supported.
  Tests: 102 pass.

Build 68 makes Clean names remember your ticks and mode between runs, and marks shortened long names in the row.
- **Clean names remembers your choices.** FileCraft keeps the mode (**English letters** or **English words**),
  the ZIP tick, the library force tick and the tick of each name in this browser (`fc-clean-prefs-v1` in local
  storage). The next **Clean names…** run opens in the same mode and with the same ticks: a name you unticked
  stays unticked, and names you ticked stay ticked when they still change. A tick or untick is saved at once;
  the tick-all box saves all names; a name that is new or has no saved tick uses the default (ticked when it
  changes). The File library Clean names dialog for linked folders saves its own ticks the same way, and the
  mode and force tick are shared between both dialogs. Saved ticks are capped at the last 400 names.
- **Note shortened long names.** When the 120-character limit cuts a name, the row now ends with a dim note
  `— shortened to fit the 120-character limit` in Case files (names in Case files, inside folders and inside
  ZIP archives) and in the File library Clean names dialog (rows and ZIP entry rows). `Names.cleanNameInfo`,
  `cleanPathInfo`, `englishNameInfo` and `englishPathInfo` report `shortened: true` when the limit cut the
  name, and `planPaths` rows carry `shortened`.
- Build 67 tick boxes in the File library Clean names dialog, per-row **Try again** and the word-safe limit stay
  the same. 682 extensions are listed and 610 are supported. Tests: 100 pass.

Build 67 adds tick boxes to the File library Clean names dialog, a per-row **Try again** for names that gave no English change, and a word-safe long-name limit.
- **Tick boxes in the File library Clean names dialog.** In the File library (This browser, linked folder), the
  **Clean names…** dialog now has a tick box on each name and a tick-all box in the table header (a dash shows
  when only some names are ticked). Rows are ticked at first. The count line and **Rename files** follow the
  ticks only: the button shows `Rename N files` for the ticked rows, unticked rows keep their old names and
  stay out of the folder rename and out of ZIP archive entry changes (their inner rows are hidden). With no
  ticked rows the count line asks you to tick a name and the button is disabled. The note under the table
  says so too.
- **Per-row Try again.** In Clean names with **English words**, a row that gave `no English change` or an
  error now has a **Try again** button. It asks the translator again for that one name and does not use the
  saved answer (`Names.englishName(name, onStatus, {force:true, fresh:true})` skips the translation cache
  and stores the new answer). After a result, **Try again** in the Overview English name row also asks the
  engine again instead of showing the cached answer.
- **Word-safe long-name limit.** When a name is longer than the 120-character limit (extension kept), the
  cut now falls at the last space or hyphen when that break is in the second half of the room, so no word is
  cut in two; a trailing space, dot or hyphen is removed. A single long word with no breaks still stops at
  the limit. The limit applies to cleaned and translated names alike.
- Build 66 tick boxes in Case files, English words for any name and rename without size limits stay the same.
  682 extensions are listed and 610 are supported. Tests: 98 pass.

Build 66 lets you tick the names to rename in Clean names, keeps all file facts when a name changes, and turns any name into English words, also names that look English.
- **Tick the names to rename.** In Clean names (the **Clean names…** button), each name in Case files now has
  a tick box and the table header has a tick-all box (a dash shows when only some names are ticked). Names
  that will change are ticked at first; untick a name to leave it out. The count line, **Rename in Case
  files** and **Save clean copies (ZIP)** follow the ticks only: unticked items keep their old names, stay
  out of the new ZIP, and an unticked folder or archive leaves its inner names out too. When no ticked name
  changes, the buttons show Cancel only.
- **English words for any name, either way.** With **English words**, the table lists every name in Case
  files. Names that look English stay unticked with `no change`, and ticking one asks the free web
  translator with auto-detect (Google `sl=auto`, then MyMemory `Autodetect|en`). The row shows `Translating…`,
  then the new name ticked (for example `Zwei glorreiche Halunken.mkv` → `Two glorious scoundrels.mkv`) or
  `no English change` unticked (for example `Notes 2024.txt`). Names that look English are sent only when
  you tick them. In the Overview tab the English name row now shows **Try an English name** for every file:
  for a name that looks English it uses auto-detect (`Intouchables 2011.mkv` → `Untouchables 2011.mkv`), and
  the result has **Rename in Case files**. The File library Clean names dialog for linked folders has a new
  tick box **Also translate names that look English** for English words mode.
- **Size and facts do not stop a rename.** A name change is only the name: the bytes, size, detected type,
  MIME type, kind, extension, evidence, entropy, checksums and dates stay the same. A file larger than
  256 MB (FileCraft reads only its first 1.0 MB) renames the same way in Case files: `Большой фильм 2026.mkv`
  (270 MB, Matroska video) → `Big movie 2026.mkv`, with Size, Detected type, MIME type and checksums
  unchanged. It cannot go into a clean ZIP in the browser; the error says `Untick it to save the other
  ticked names.` and with that file unticked the ZIP holds only the ticked items. Names keep their
  extension, so the type stays right. After a page reload the renamed Temp items have the same facts and
  checksums.
- Build 65 home database part, floating scan bar and free web translator without the 5 s wait stay the same.
  682 extensions are listed and 610 are supported. Tests: 96 pass.

Build 65 adds a database part to the home page, a floating folder scan status bar and removes the wait before the free web translator.
- **Database on the home page.** The start screen shows a Database part: one row for each database
  (`Temp — this browser (Chrome-XXXX)` with **in use**, **primary** and **temp** tags and its source,
  file and size counts), a **Database** list with **Use**, and **New database** with **Create and use**.
  A change updates the rows and the hint, which names the database in use, its counts, the tags and the
  primary (Master DB). **Use** and **Create and use** change only the database in use, then FileCraft
  opens the File library at the files in that database (Browse tab, first source; the add buttons when
  it is empty). This works also when that database was already in use, after a page reload, and after
  a switch in the File library. The counts of the database in use are fresh after a folder add.
- **Folder read and scan status bar.** A small floating bar at the bottom of the window shows folder
  reading and scans and goes away when the work ends. In Case files and when adding a folder to a
  database it shows `Reading folder "<name>"… 240 files found`, `Saving "<name>" to "<database>"… 12 of
  120 files` and `Scanning "<name>"… 12 of 120 files`. In the File library (This browser), **Add folder…**
  and **Link folder…** show the same in the bar and in the File library progress line (`Reading folder
  Album… 120 files found`, `Saving Album · 12 of 120 files`, `Scanning Album · …`). The tree and folder
  view still say `Reading folder…` at the folder.
- **No 5 second wait before the free web translator.** Build 64 waited 5 seconds for the browser
  built-in translator model download before it used the free web translator. Build 65 checks what the
  browser says about its model first (`available` = on this device; `downloadable` or `downloading` = a
  download is needed; `unavailable` = no model; `none` = no built-in translator). A model on this
  device uses the built-in translator with the free web translator as backup as before. When no model
  is on this device, FileCraft asks the built-in translator and the free web translator (Google
  Translate, then MyMemory) at the same time and uses the first answer, so a name is translated in
  about 1 to 2 seconds instead of waiting 5 seconds first. Results still show the engine that answered,
  and a repeated name is a cache hit.
- **Clean names English words.** Checked with the real free web translator: the Clean names dialog with
  **English words** turned `Разыскивается Дед Мороз.2026.WEB-DLRip.x264.seleZen.mkv` into `Wanted Santa
  Claus.2026.WEB-DLRip.x264.seleZen.mkv`, the French name into `Far from me, near you (2020) MULTi 1080p
  10bits BluRay x265 EAC3 AAC 5.1 -Punisher694.mkv`, `Секретный документ 2026.pdf` into `Secret document
  2026.pdf` and `Мой отпуск 2026 WEB-DL 1080p.mkv` into `My vacation 2026 WEB-DL 1080p.mkv`.
- Build 64 free web translator backup, Build 63 Latin-script names and Build 62 English name row and
  Full path stay the same. 682 extensions are listed and 610 are supported. Tests: 95 pass.

Build 64 makes Try an English name work when the browser built-in translator cannot start.
- **Free web translator as backup.** The browser built-in translator needs its language
  model. In some browsers or setups the model download does not start
  (`availability` says downloadable, but nothing happens). Before Build 64 the row stayed
  on "Trying an English name…" and then stopped with "The English model did not
  finish", so there was no English name. Now FileCraft waits 5 seconds for the built-in
  model to start or show download progress. If nothing happens, it asks a free web
  translator that needs no key: Google's public translate endpoint, then MyMemory. The
  row shows "Translating the name with the free web translator…" and the result names
  the engine that answered: "— English words from the free web translator (Google
  Translate)". The free web translator is also used when the browser has no built-in
  translator at all (Firefox, Safari), so Try an English name works there too. Later
  clicks for the same language go straight to the free web translator in that page.
- **Privacy.** Only the name text is sent, not the file. Language AI… and the English
  name row say that the browser translator uses the free web translator as backup. An
  engine chosen in Language AI… (local LLM, Google Gemini, Hugging Face,
  Transformers.js) is used as before and does not fall back to the web translator;
  Transformers.js in this browser stays the fully local option.
- Build 63 Latin-script names and Build 62 English name row and Full path stay the same.
  682 extensions are listed and 610 are supported. Tests: 95 pass.

Build 63 turns Latin-script names (French, German, Spanish and more) into English words too.
- **Try an English name works for French and other Latin-script names.** Before Build 63 it
  ran only for names in another script (Russian, Japanese and so on), so a French name
  such as `Loin de moi, près de toi (2020) MULTi 1080p 10bits BluRay x265 EAC3 AAC 5.1
  -Punisher694.mkv` only lost its accents. Now FileCraft guesses the language of a
  Latin-script name from its special letters and common words (`Names.latinLangOf`:
  French, German, Spanish, Italian, Portuguese, Dutch, Swedish, Danish, Finnish,
  Hungarian, Polish, Czech, Romanian, Turkish, Vietnamese, Indonesian). A name with a
  detected language has the **Try an English name** button. An English or unclear name
  shows `already English words` (or `already English letters`) with no button, and it
  is not sent to the engine.
- **Engines.** The browser built-in translator uses the guessed language as the source
  (`fr` → `en`). A local LLM or an API engine gets the language name in the prompt
  ("Translate this French file name …") and a system prompt that keeps years, numbers,
  release tags (1080p, 10bits, BluRay, x265, EAC3, DUB, MULTi, WEB-DLRip) and English
  words unchanged. Transformers.js `auto` uses m2m100_418M with the guessed language
  code, and NLLB uses its own language code. With no engine, a Latin-script name still
  falls back to English letters only.
- **Convert and Clean names.** **Save a copy with an English name** and **New ZIP with
  English file names** now also show for Latin-script names with a detected language.
- Build 62 English name row, Try an English name and Full path stay the same. 682
  extensions are listed and 610 are supported. Tests: 95 pass.

Build 62 shows the English (converted) name and the full folder path in the report.
- **English name.** The Overview Identity card has an **English name** row under
  **File name**. It always shows the English-letters name (`Names.cleanName`), for
  example `DrimKvil. Korporatsiya grez.2026.DUB.WEB-DLRip.x264.seleZen.mkv`, with
  **Copy**, or `— already English letters` when the name needs no change. When the
  name has a non-Latin script, the row also has **Try an English name**: it sends
  only the name to the English engine from **Language AI…** (for example the browser
  built-in translator or a local LLM) and shows the English-words name below, with
  **Copy** and **Try again**; the engine name is printed next to it. With no engine
  set up, the button opens the Language AI… window. While the engine works the row
  shows its status (for example the model download percent).
- **Full path.** The **Full path** row (Overview and the Preview footer, with
  **Location** = its folder) shows the full path of the file. Files opened from the
  File library carry their real path: the library folder path plus the file path
  inside it, for example `\\fileserver\folder\folder\sub\file.mkv` (backslashes
  for Windows paths, slashes for others). Browsers do not tell FileCraft the folder
  of files added by name (Add file…, Add folder…, drag and drop), so the row has
  **Set folder…**: type the folder once, for example `\\fileserver\folder\folder`
  or `C:\Users\You\Downloads`, and FileCraft shows `<folder>\<file name>`. The
  setting is saved in this browser (localStorage `fc-base-path`), applies to every
  case file added by name, and a picked folder name is not repeated when it equals
  the last folder in the setting. **Clear** removes it. A file that came from the
  File library keeps its own full path and has no Set folder button. The full path
  is stored with Temp items, so it stays after a reload. The English-words try
  result is not saved.
- Build 61 Explorer link, Add file… / Add folder… and the clearer Case files
  sidebar stay the same. 682 extensions are listed and 610 are supported.
  Tests: 95 pass.

Build 61 adds an Explorer link, renames the add buttons and makes the Case files sidebar clearer.
- **Explorer** is in the top bar between **Home** and **Add file…**. It opens the Case
  files explorer: the file list on the left and the report on the right. It also opens
  when there are no case files yet, with **Add file…**, **Add folder…** and **Try
  sample files** in the report area and `No case files yet.` in the list.
- **Open file…** is now **Add file…** and **Open folder…** is now **Add folder…** in the
  top bar and on the start screen. These buttons add items to the Explorer and keep them
  in Temp (this browser), also when a database is in use. A database gets a copy only
  with **Put in …** in the right-click menu.
- **Compact, clearer rows.** Each Case files row shows its storage badge and the file
  size first, then the type, for example `Temp 32 bytes · Plain text` or `in "B43 Alpha"
  76 bytes · Internet shortcut (URL)`. The Temp badge means the item is not in a
  database yet; a database badge shows a database with a copy. Folder rows show their
  folder and file counts, their size when known, and the path.
- **Where items are stored.** A line under the Case files title gives the item count,
  the total size and the storage split, for example `3 items · 85 bytes · Not in a
  database: 2 · In "B43 Alpha": 1`. The temp note says `N items not in a database yet.
  Kept in Temp (this browser), also when a database is in use.` The bar under the top
  bar counts case items not in a database (kept in Temp).
- **File library databases.** The Database list shows each database with its source,
  file and size counts (`B43 Alpha · 3 src · 3 files · 40 B`). A new list under the
  Databases row shows every database with its tags (**in use**, **primary**, **temp**)
  and what it holds.
- Build 60 checkboxes, Ctrl+click range select and **Add to archive** stay the same.
  682 extensions are listed and 610 are supported. Tests: 95 pass.

Build 60 adds checkboxes, click + Ctrl range select and **Add to archive** to Case files.
- Every row in **Case files** has a checkbox: root files, folders, the files inside
  folders (in the tree and in search results). Click a checkbox to check or uncheck one
  item. Uncheck a row to leave it out of the archive.
- Click one row, then **Ctrl+click** (or Cmd+click, or Shift+click) another row to
  check the range from the first row to the second. A plain click checks only that
  row. The arrow keys still move, expand and collapse. Right-click a row that is
  already checked keeps the other checks.
- A selection bar above the list shows **All** (check every row shown; a dash when
  only some rows are checked), the count (`3 of 7 checked` or `None checked`) and
  **Add to archive** (disabled when nothing is checked). The count follows the rows
  shown, so a collapsed folder or a search filter counts only the rows on screen. A
  checked folder includes every file inside it.
- **Add to archive** puts the checked items into a new ZIP archive called
  `FileCraft-archive.zip` (`FileCraft-archive-2.zip`, `-3`, and so on when that name
  is taken). Folder items go in as `Folder/name` paths. The archive is saved to
  Downloads and added to **Case files** as a Temp item (unchecked, and opened for
  review), and it can be put in a database like any other file. Unchecked rows are
  left out. A file over 200 MB or a total over 512 MB stops the archive with a
  message; items FileCraft cannot read are left out and the count is in the message.
  The right-click menu has **Add checked items to an archive (ZIP)**. 682 extensions
  are listed and 610 are supported. Tests: 95 pass.

Build 59 fixes the primary option, refresh data loss, database UI duplicates and drag and drop.
- **Primary (Master DB) and Temp are separate.** The `temp` flag marks only the
  built-in Temp store (`browser-<tag>`), not the primary database. A named database that
  is primary no longer shows `(temp)` in the Database list, is not counted as the Temp
  store, and its bar text and hints are correct. The database in use opens again after a
  page refresh. Switching the Database list, **Use** with the box clear, **Create and
  use** and closing the page change only the database in use; the primary changes only
  with **Set as master**, **Make primary**, the Use checkbox or the folder database found
  checkbox. **Remove current** works for a database in use that is not the primary; the
  primary (Master DB) and the Temp store cannot be removed.
- **No lost updates.** Each database change is queued, so two changes at the same time
  (two folder adds, a put and a rescan, and so on) no longer overwrite each other.
- **Refresh during a long add.** **Add folder…** and **Link folder…** save the source
  before the scan starts. A refresh during the scan keeps the source; it shows that the
  scan did not finish and **Rescan** scans it again. **Clean names** saves progress every
  few files.
- **Auto-save to file.** A linked folder's database file is written again after every
  change: add, rescan, clean names, database rename, pulled copies and **Save now**.
  **Save now** still rewrites all folder database files on request.
- **One database UI.** The main-page bar shows the active database and **Open library**
  only; the top-bar Database list, **Databases…** menu and **Add folder to database…**
  are removed. **Database files…** lists folder database files and copies only; the
  duplicate Use, Set as master, Rename, Delete and New master actions are removed. The
  File library Databases row and the **Use…** dialog are the one place to switch, create,
  rename, remove, empty and set the primary (Master DB). **Empty…** on the Temp store
  opens the Empty temp dialog and also clears Temp items from Case files.
- **Drag-drop fallback.** A dropped folder is read with `getAsFileSystemHandle()` when
  available, then with `webkitGetAsEntry()`, then plain files from `dataTransfer.files`.
  This works in the File library and in Case files. A folder dropped on the library that
  holds a FileCraft database file in its root opens the FileCraft database found dialog.

Build 58 adds links to get each key or token.
- **Language AI…** shows a link in each key hint: Google Gemini —
  `https://aistudio.google.com/apikey` (`Get a Gemini API key`); Cloudflare Workers AI —
  the Cloudflare API tokens page and the Workers AI REST API guide (for the Account ID);
  Hugging Face — `https://huggingface.co/settings/tokens/new`. The local LLM rows link to
  their download pages (Ollama, LM Studio, llama.cpp releases). Links open in a new tab.
- A Google Gemini HTTP 400 "API key not valid" error now says that Google Gemini did not
  accept the API key and points to `https://aistudio.google.com/apikey`.

Build 57 adds custom ports for local LLMs.
- In **Language AI…**, the **Address (host:port)** and **Model** boxes for Ollama, LM
  Studio and llama.cpp server are visible at all times, not only on the selected engine
  row. Type any port: `http://127.0.0.1:9931`, `127.0.0.1:9931`, `9931` and `:9931` all
  mean `http://127.0.0.1:9931`. A server started with `llama-server --port 9931` works
  by typing `9931` in the llama.cpp server Address box.
- **Find local LLMs** (on window open and with the button) checks the typed or saved
  address first, then the default address for that engine. A found engine fills its own
  Model box, and the Address box shows the address that answered. **Test engine**,
  **Save** and English names use that port; the address is kept in this browser for the
  next visit. Error hints now say to check that the Address and port match the running
  server.

Build 56 opens and renames files larger than 4 GB.
- Files over 256 MB are not loaded into memory as a whole. The main viewer (**Add file…**,
  **Open folder**, drag and drop, File library **Open**) reads only the first 1 MB, names the
  type from that start, and shows the size from the file. **Overview** shows
  `Read: First 1.0 MB of 4.50 GB` and marks CRC32, MD5 and SHA-1 `not calculated`;
  **Hex & text** shows the first 1 MB (1,024 hex pages); **Convert** shows a note in place of
  copies. Large audio and video play from the file itself (in-tab file, linked folder) or
  from the local server stream, not from a copy in memory.
- In **Local server** mode, **Open** of a large file fetches only
  `/api/files/:id/raw?head=1048576` (the new `head=N` option returns the first N bytes, at
  most 64 MB). The server scan reads the first 1 MB of large files for the type and streams
  the SHA-256 of files up to 16 GB (`FILECRAFT_HASH_MAX`, default 16 GB), so Overview shows
  that SHA-256 with the note `The SHA-256 comes from the local server scan.`
- **Clean names…** in the File library (linked folder) moves each renamed file with
  `move()` when the browser has it, or writes the old `File`/`Blob` under the new name and
  then removes the old name. The file bytes are not read into memory, so files over 4 GB
  rename on disk.
- **Add folder…** and **Link folder…** no longer copy files over 256 MB into browser
  storage; such files stay available in the tab, or from the linked folder. After a page
  reload, File library **Open** tells you to link the folder again or use Local server mode.
- Large files are not kept in Temp. **Clean names → Save clean copies (ZIP)** stops with a
  clear message when a file over 256 MB would be inside the ZIP, and **Rename in Case
  files** still renames a large file in the list.

Build 54 finds folder databases and stores folder sizes.
- **Add folder…** and **Link folder…** look in the root of the chosen folder for a FileCraft
  database file (`FileCraft-*.filedb.json`). When one is there, a dialog `FileCraft database
  found` names the file, the source, its file count and total size and the save time, and asks
  `Do you wish to use it?` with **Use this database**, **Add folder as a new source** and
  **Cancel**.
- **Use this database** compares the saved database with the folder now: files in the database,
  files in the folder, new files, changed files (size or date differs) and files not in the
  folder now. Tick **Add new files to this database** to keep the saved list, names and sizes
  and read only the new files; or tick **Refresh scan for changes** to read the whole folder
  again (adds new files, updates changed sizes and dates, drops files not in the folder now;
  the add box is turned off while the scan box is ticked). With neither box ticked the saved
  list is used as it is. **Back**, **Cancel**, Esc or a click outside closes the dialog;
  **Add folder as a new source** ignores the database file and adds the folder as a normal
  source.
- With **Link folder…** the updated database file is written back to the same file in the
  folder after **Use database**. With **Add folder…** the folder is not linked, so the
  database file in the folder is not changed; the loaded files are saved in this browser
  instead.
- Saved files keep their sizes from the database file; new files and a refresh scan read the
  real file sizes. Database files now store `fileCount` and `totalBytes` for every folder,
  `totalBytes` and `folderCount` for the source, and `size` and `mtimeMs` for every file, so
  folder tree sizes come from the database file.

Build 52 adds right-click menus to the File library side panel.
- Right-click a source in **Sources**: **Open source**, **Search this source**, **Rescan source**
  (or **Pull again** for a pulled source), **Pin to Quick access**, and **Remove from here…**.
- **Remove from here…** (and the **Remove** button in the source bar) opens a validation
  dialog. It names the source, the database and the file count, and says what happens to
  the files (in browser mode the folder and its database file stay where they are; a copied
  upload is deleted inside FileCraft only). **Cancel**, Esc or a click outside closes it
  without changes. **Remove source** removes only that source from the current database and
  shows the first remaining source, or the empty panel when none are left.
- Right-click **All sources** for **Search all sources**. Right-click a **Quick access** pin
  for **Open pinned folder** and **Remove pin**.

Build 51 makes a database selection show its files.
- Picking a database in the File library **Database** list, creating one with **Create and use**,
  **Database files… → Use this database**, the top bar **Database** list, or
  **Databases… → Use "<name>"** switches the database and shows its files in the **Browse**
  folder tree. The first source opens at once; a database you visited before opens its
  remembered source and folder. **Search** is not forced.
- A database with no files opens in **Browse** with an empty panel and **Add folder…** /
  **Add files…** buttons (Local server mode: **Choose folder…** / **Add files…**).
- **Add files…** adds single files as a new source in the current database (type a Name
  first, or it is called Files). It is in the side panel and the empty panel, in browser
  mode and Local server mode. In browser mode the added bytes are kept in IndexedDB
  (`filebytes` store), so **Open**, **Preview**, **Text** and **Rescan** still work after a
  page reload; removing the source, emptying the database or removing the database
  deletes those bytes.
- Folder rows keep **Open folder**; file rows keep **Preview**, **Open** and **Text**;
  double-click still goes into a folder or opens a file in FileCraft.

Build 50 adds **Language AI**: choose the engine that turns names into English words.
- **Language AI…** (top bar): pick an engine, press **Test engine** (it translates
  `請求書`), then **Save**. The choice is used by **English words** in Clean names
  (top bar and File library) and by **Save a copy with an English name** on the Convert
  tab. **English letters** never uses an engine.
- **Local LLM on this computer** — Ollama (`http://127.0.0.1:11434`), LM Studio
  (`http://127.0.0.1:1234`) and llama.cpp server (`http://127.0.0.1:8080`), all
  through the OpenAI-compatible `/v1/chat/completions` chat. **Find local LLMs** looks
  for them when the window opens and with the button; found models fill the model box.
  The address and model can be edited, and any port works (see Build 57). Nothing leaves the computer. If the page is not
  on the same address, the LLM must allow this page (CORS): for Ollama set
  `OLLAMA_ORIGINS=*` before it starts, in LM Studio turn on CORS.
- **Free API keys** — Google Gemini (`gemini-3.5-flash-lite`, free tier, key from
  Google AI Studio; prompts on the free tier may be used by Google) and Cloudflare
  Workers AI (Free plan, 10,000 Neurons a day, account ID and token). Cloudflare sends
  no CORS headers, so the browser cannot call it directly; FileCraft says so and does
  not hide it. Hugging Face Inference is listed too, with the note that free accounts
  have no inference credit now (PRO or bought credits are needed). Keys are kept in
  this browser only (localStorage, not written to databases or exports).
- **Model in this browser** — Transformers.js, loaded from `cdn.jsdelivr.net` on first
  use, running on ONNX Runtime Web inside a Web Worker so the page stays responsive.
  The default model `auto` picks a small one-language model for Japanese, Chinese,
  Korean, Russian, Ukrainian, Arabic, Hindi and Thai (`Xenova/opus-mt-xx-en`) and
  `m2m100_418M` (about 470 MB) for the other languages. The model downloads once from
  Hugging Face and stays in the browser cache; after that it works offline. The model
  box takes any Hugging Face model name.
- **What is sent:** only the name text you ask to translate goes to the engine you
  pick. Files are never uploaded. OCR in the File library still uses Tesseract.js (or
  the Tesseract command) on the local server; browser OCR was not added.

### 2. Inspect it

The **Overview** tab shows: detected type, MIME type, name check, evidence, size,
modified date, entropy (with a plain meaning), first bytes, SHA-256, SHA-1, MD5,
CRC32 (each with a Copy button), and type facts: pixel size, text lines, words
and encoding, table rows and columns, archive size and compression, binary
machine type and so on.

The **Hex & text** tab shows the raw bytes in pages of 1,024 bytes, with
First/Back/Next/Last and "Go to offset", plus the readable strings found in the
first 2 MB.

### 3. Preview it

| Kind | Preview |
| --- | --- |
| Picture the browser can decode | the picture, Fit or 100 % zoom, pixel size |
| Text and code | line-numbered text, line cap 5,000; encoding picker (Auto, UTF-8, Windows-1252, ISO-8859-1, UTF-16 LE/BE) |
| JSON | formatted view (the file does not change) |
| CSV / TSV | table view, or the raw text |
| HTML | the page as it looks in a sandboxed frame (own styles kept, scripts and forms off), the clean page (no styles), or the source |
| Markdown | rendered page, or the source |
| PDF | page by page with Back/Next (pdf.js) |
| Word, ODT, RTF, EPUB, FB2, EML, VCF, ICS… | the document as clean HTML (CraftWorks reader) |
| Excel, OpenDocument sheet… | the cells as a table |
| PowerPoint, OpenDocument slides… | one card for each slide |
| CBZ comic | contact sheet of the pages |
| ZIP (and APK, JAR, XPS, KRA, ORA, 3MF, WHL…) | the entry list with sizes and dates; press a file to look inside it (pictures, text, HTML pages and PDF show in place), or Save to keep it |
| Sound, video | a player |
| Font | a specimen at 20, 36 and 60 px with your own sample text |
| Everything else | name, facts and the first 512 bytes in hex |

### 4. Convert it

Each conversion makes a new copy in the Downloads folder; the original file is
never changed. The button list only shows what fits the file:

- **Name:** save a copy with the right extension (`.png`, `.pdf`, `.txt`…), a
  copy with a clean name (English letters, safe characters) or, in Chrome or
  Edge, an English name from the browser translator.
- **Picture:** PNG, JPEG or WebP. Clear parts stay clear in PNG/WebP and turn
  white in JPEG. Long side is capped at 6,000 px.
- **Text:** UTF-8 text (from the picked encoding); Base64 text for any file.
- **Table:** CSV, TSV, JSON records, a small HTML table.
- **JSON:** formatted, compact, or CSV rows (a list, or a list of objects; a
  wrapper object with one array uses that array).
- **HTML:** the page with its styles and no scripts or forms, clean HTML, plain
text from HTML. **Markdown:** HTML page.
- **Documents:** plain text and clean HTML.
- **Sheets:** CSV and JSON.
- **Slides:** a text outline of every slide.
- **PDF:** plain text of every page (first 400 pages), or one PNG per page in
  a ZIP at 108 DPI (first 60 pages).
- **ZIP:** every file unpacked into a fresh ZIP (new archive is deflated again),
  or a fresh ZIP with clean entry names (English letters or English words).
- **GZIP:** the file inside, under its own name.

### 5. See the extension list

The **Extension list** button in the top bar opens the list: 682 extensions in
14 groups (Images, Documents, Text, Code, Ebooks & comics, Archives, Sound,
Video, 3D & CAD, Fonts, Programs, Data, Disks, Email & contacts). The window
has three buttons: **All**, **✓ Supported** and **— Unsupported**. Each button
shows a card that says what the section is for:

- **✓ Supported** (610): FileCraft finds the type from the file itself (bytes,
  text, or an alias of a checked type), and a made test file of it passes in
  the automated tests. Each row shows how FileCraft finds it and what it does
  with the file: view → convert. 322 are found from bytes, 195 from text, 93
  are alias names (`.jpeg`, `.docm`, `.cbr`, `.potx`…).
- **— Unsupported** (72): name only; FileCraft has no byte check yet and marks
  such files **Name only**. This is the to-do list: each row shows apps that
  open the file and the next step to add a real check. Each row also has a
  **Sample** button that makes a small sample file; FileCraft still marks it
  **Name only**.

Every supported row has a **Test file** button, every name-only row has a **Sample** button, and the bar above the list has **Make test files (682)**: they make the same small files as the checker and add them to Case files (Temp, this browser only; nothing is written to disk). Most test files are tiny made byte or text headers. BMP and PNG are real 64 × 40 pictures (GIF 1 × 1), WAV and AIFF are 8 seconds of 16-bit music with ID3 tags and a BMP cover, MIDI is a 4-second format 1 tune at 120 BPM in 4/4, and MP3 is a real file with ID3 tags and a BMP cover. ZIP packages are real ZIP archives: DOCX, XLSX and PPTX (and their template and macro alias names, with matching content types) have the content types, relationships and parts their readers expect; ODT, ODS, ODP, ODG, EPUB and IBOOKS store `mimetype` first and uncompressed with manifest, styles, metadata and NCX; CBZ holds real PNG pages, and ORA and KRA hold real PNG images. The name-only samples are mostly neutral binary bytes with the extension in the file; DIB is a real 64 × 40 DIB body, COM is a tiny DOS program, and lz, lzo, hdf, vpk and wad carry the format start block. The samples come from `js/testfiles.js`, used by both the app and `tools/check-types.js`. The two `.ts` rows make `test-bytes.ts` and `test-text.ts`; every other file is `test.<ext>`. A file whose name is already in Case files is not added again; alias samples with the same bytes as their target type are all added.

Rows also show **Apps that open it** where known: 407 of 682 rows have this
line (335 supported, 72 unsupported). Supported rows get apps from the public
gist [Interactive Guide to File Extensions: Descriptions & Tools](https://gist.github.com/madhurimarawat/f30f48d700a45f397b55f64adf841536)
by madhurimarawat (159 entries; emoji and backticks removed, alias names use
the apps of their type; `.mod`, `.json`, `.tar` and video `.ts` are left out
because the gist rows are for other types). The 72 unsupported rows and the names
added in Builds 8, 9, 10, 11, 12 and 13 use a short pick of apps where the gist
has no row. The gist still lists 70 names FileCraft does not have; the 7 names from
the GeeksforGeeks list are covered. The Wikipedia list has about 1640
extensions: 340 were in FileCraft before Build 9, and Build 9 adds 67 of the
missing names. The other ~1230 are niche, game-specific or ambiguous names,
so they are not added. The Library of Congress list has 340 format groups;
many are codecs or formats FileCraft already knows under another name
(.wav, .tif, .jpg), Build 10 adds 30 of the useful missing names, and the
other groups are codecs, old cameras or niche data formats. The
file-extensions.org "System file" list has 472 extensions: 18 were in
FileCraft, and Build 11 adds 20 of the missing names. Most of the other ~434
are internal cache, device, font and installer files with no fixed header, or
plain text that shares a name with another type, so they are not added. The
other file-extensions.org file-type lists (40 pages) have 9694 distinct
extensions: 438 were in FileCraft before Build 12, Build 12 adds 40 of the
missing names, and Build 13 adds 27 more from across the lists (including .shp
and .shx, which had a check already but no row). Most of the other ~9189 are
rare, vendor or unclear names, so they are not added.

Search by extension, type, MIME type, app or next step; filter by section or
group. The same data is in `docs/EXTENSIONS.md` (grouped tables with an Apps
column, plus the unsupported to-do table) and `docs/extensions.csv` (one row
per extension, for spreadsheets). `node tools/check-types.js` checks every row
again, updates the tick marks in `js/types.js` and rewrites both files.
`npm test` runs the checker too.

### 6. Catalog and search a local library (Build 18)

The **File library** button in the top bar opens the local catalog (it needs
the small Node server above). It has four views on one page:

- **Browse.** Pick a source on the left, or **All sources**. Press a folder row
to go down; the crumbs and **Up** go back. Folder rows show their total file
count and size. **Open** on a file closes the library and opens the file in
the main FileCraft viewer.
- **Search.** Type words to search names, paths and text together (all words,
exact phrase, or name only), filter by kind, and sort by relevance, name,
size, date or path. Hits show their source, kind, size and a marked snippet;
text hits say `text`, `pdf` or `ocr`. With an empty box the same view lists
and sorts files.
- **Storage.** Totals for the selected source or all sources, the largest
files, and duplicate groups found by SHA-256 with the wasted bytes.
- **Add a source.** Type a folder path (suggestions for Documents, Google
Drive and OneDrive appear when those folders exist) and press **Scan folder**,
or drop a folder on the drop card. A drop copies the folder with its
subfolders and empty folders, then indexes it. Each source has **Rescan**,
**Run OCR** and **Remove** buttons. Remove keeps files on disk for scanned
sources and deletes the copied folder for a drop.
- **Store in another database.** Tick the box on files or folders, or
right-click a row, then pick a database and press **Store**. The copy shows
as `Pulled from "<database>" / <source>` and has **Pull again** instead of
**Rescan**. Google Drive and OneDrive suggestions use the local synced
folder; on Windows Google Drive is often `G:\My Drive`.

Search results can show the extracted text in a Text window, with **Copy** and
**Download .txt**, or open the file in FileCraft. The top bar has **Export for
AI (.jsonl)** (metadata plus text for each file) and **Export CSV**. Text and
OCR work without extra setup for plain text, HTML, PDF text layers and the
CraftWorks formats. OCR needs Tesseract on `PATH` or the optional `tesseract.js`
package from `npm install`; OCR of scanned PDF pages also needs `pdftoppm`
from Poppler. All facts, limits and the planned move to a stronger backend
are in [docs/CATALOG.md](docs/CATALOG.md).

## Safety and limits

- All work is local. Nothing is sent anywhere. The file library server binds to
  `127.0.0.1` by default, stores its data in `server/data`, has no login and
  must not be exposed to the internet.
- Hex pages are 1,024 bytes. Strings scan the first 2 MB and list up to 160.
- Files over 256 MB open in a partial-read mode: only the first 1 MB is read in the
  browser, media plays from the file or the server stream, and CRC32, MD5 and SHA-1
  are not calculated (Local server mode adds the streamed SHA-256 from the scan).
  Convert copies and clean ZIP copies are not made for these files. In the local
  server, `/api/files/:id/raw?head=N` returns at most 64 MB, and scans hash files up
  to 16 GB (`FILECRAFT_HASH_MAX`).
- Text preview stops at 5,000 lines and 200 KB per ZIP entry; the Convert tab
  always works on the whole file.
- ZIP extraction caps: 200 MB per entry, 512 MB per run, 400 files for
  "Unpack all". A larger result stops with a clear message. ZIP entry preview
  uses the same 200 MB per-entry cap as Save; preview text still stops at 200 KB.
- Dropped folders on the file detective open as folders in **Case files**.
  Each folder loads one level at a time when you open it. A file is read only
  when you press it inside its folder; the rest of the folder is not loaded
  into memory. Folders deeper than 20 levels are not opened.
- **Not supported** in the static page: password-protected files (ZIP entries
  say "locked"; Office files say "Password-locked"), unpacking
  RAR/7z/BZIP2/XZ (they are named, not opened), writing back to Office/PDF/EPUB,
  OCR of scanned PDFs. (The local File library can OCR pictures and scanned
  PDFs when Tesseract and Poppler are installed.)
- The local library does not sign in to Google Drive or OneDrive. It scans
  their local sync folders, or a folder dropped in the browser. It has no file
  watcher: press **Rescan** after files change. Files over the read, hash or
  OCR limits are still listed, with that fact missing and the reason shown.
- Old binary Office formats (.doc, .xls, .ppt) give their text only, as in the
  bundled reader.
- Preview of HEIC, TIFF, PSD and camera RAW depends on the browser's own image
  decoder; when the browser cannot draw it, FileCraft says so and still offers
  the hex view and Base64 copy.

## Files

```
index.html, app.css        the page and its look
js/types.js                the extension list: name, MIME, group, how it is found, preview, convert, tick, app and next step (unsupported)
js/identify.js             signatures, container sniffing, text and name checks
js/hash.js                 CRC32, MD5, SHA-1/256 (Web Crypto), entropy, strings, Base64
js/zip.js                  ZIP read/extract/make, gzip gunzip (DecompressionStream), old ZIP name decoding
js/zip-legacy.js           common Han and Hangul tables for old ZIP name decoding, made by tools/build-zip-legacy.py
js/names.js                clean file names: romanize, safe names, unique paths, English words (browser translator or FileCraftAI engine)
js/ai.js                   Language AI: local LLMs (Ollama, LM Studio, llama.cpp), Gemini, Cloudflare, Hugging Face, Transformers.js
js/names-han.js            Han readings table from Unicode Unihan (pinyin, Japanese on), made by tools/build-names-han.py
js/tables.js               CSV/TSV/JSON/spreadsheet-cell helpers
js/history.js              document history helpers: text-file check, search in names and content, folder hit search and folder counts, snippets, view list merge, when labels
js/counts.js              item counts per folder, per loaded folder tree and per album (with a + for unknown parts)
js/covers.js              folder cover thumbnail helpers: picture key, whole-picture check, folder signature, candidate list and pick
js/testfiles.js            test files and name-only samples: one small sample for each of the 682 extensions (real BMP/PNG/GIF, WAV/AIFF/MIDI/MP3, real ZIP packages, 72 name-only samples), shared by the app and the checker
js/app.js                  screen, previews, conversions, samples, extension list, events
js/catalog.js              file library page: sources, browse, search, storage, upload, OCR text
server/server.js           local library server: static page, HTTP API, job queue
server/store.js            CatalogStore: SQLite + FTS5 schema, search, browse, storage, export
server/scanner.js          folder walk, incremental scan, OCR pass, folder totals
server/extract.js          text extraction by type, PDF.js in Node
server/ocr.js              OCR engine detection (Tesseract CLI or tesseract.js), PDF pages
js/vendor/craftworks-import.js   CraftWorks file readers v1.9 (MIT), for documents
js/vendor/pdf.min.js, pdf.worker.min.js   pdf.js 3.x (Apache-2.0), for PDF
test/*.test.js             265 node:test tests (identify, hash, zip, tables, types, testfiles, counts, catalog, names, ai, albums, history, library)
tools/check-types.js       runs the detector on the test files from js/testfiles.js, writes the ticks and docs
tools/build-names-han.py   makes js/names-han.js from the Unicode Unihan zip (python3, not needed at run time)
tools/build-zip-legacy.py  makes js/zip-legacy.js from Tesseract langdata frequency lists (python3, not needed at run time)
docs/EXTENSIONS.md         the extension list with check marks (made by the checker)
docs/extensions.csv        the same list as a spreadsheet (made by the checker)
docs/CATALOG.md            file library design, research notes, API, limits and migration plan
docs/CHANGES.md            FROM → TO table of every change, limits, check list before a live run
```

The bundled readers are copies from `apps/syncraft/js/vendor/` in the craft
workspace, made by the same author. They are unchanged.

## Tests and checks

```
npm test                  # 256 pass, 0 fail (includes the type checker)
node tools/check-types.js # 682 extensions: 610 checked, 72 name only, 0 failing
node server/server.js     # local library at http://127.0.0.1:4318/
```

Checked in a real browser (Chromium, 1280 × 800 and 600 × 900):

- "Try sample files" makes 8 files in the page (PNG, text, CSV, JSON, a
  mislabeled PNG named `.jpg`, DOCX, PDF, ZIP); all open, no page errors.
- Real files uploaded: a 38 KB PDF, a PDF named `.txt`, Markdown, EPUB, GZIP,
  a text file named `.jpg`, random `mystery-unknown.dat`, a 13 MB 3200 × 3200
  PNG, a minimal XLSX workbook, a Windows-1252 text file and a 5 KB text file
  dropped on the window.
- Previews seen working: picture (with pixel size), text with line numbers,
  CSV table, formatted JSON, Markdown rendered and source, HTML sandbox shell,
  DOCX, XLSX table, EPUB, PDF page with drawn text, ZIP list and entry peek.
- Conversions checked from the saved bytes: text, CSV → JSON/CSV, JSON → CSV,
  rename (`.png`, `.pdf`, `.txt`), PNG → JPEG/WebP, DOCX → TXT/HTML, EPUB →
  TXT, PDF → TXT and PNG ZIP, ZIP unpack, GZIP unpack, XLSX → CSV/JSON, Base64.
- Encoding picker: Windows-1252 file shows `café` on Automatic and a
  replacement mark when forced to UTF-8.
- Hex pages, offset jump and strings list; remove one file, Clear all.
- No sideways scroll at 1280 × 800 or 600 × 900.
- Build 2, extension list: the button shows 491; the window lists 491 rows
  in 14 groups, 323 checked and 168 name only. Search `sqlite` → 3 rows, `gif` → 1,
  `zzzz` → "No extensions match that search", group 3D & CAD → 25 rows
  (`.glb` checked, 24 name only); Checked filter → 323 rows, 0 name only;
  Disks group → 7 checked and 10 name only; Escape, Close and a click on the
  dark backdrop close it. No row overflow at 600 × 900, no page errors.
- Build 2, name-only guesses and `.ts`: a random `plan.dwg` → "AutoCAD
  drawing (DWG)", "Only the name says …", Name only; a random `hero.cbr` →
  "Comic book RAR archive (CBR)", Name only; `stream.ts` with transport
  stream bytes → MPEG transport stream; `types.ts` with text → TypeScript;
  `photo.JPEG` with PNG bytes → Name disagrees; `poster.eps` → EPS image.
- Build 3: badge `Build 3`; extension list shows `491 extensions · 457 checked
  with a made test file · 34 name only`. 12 made files were given to the file
  input in the page (made in script, not real files from other apps):
  `paint.kra` → Krita document (ZIP package), `part.3mf` → 3MF 3D print model,
  `setup.msi` → Windows installer (MSI), `bootx64.efi` → EFI firmware program,
  `plan.dwg` → AutoCAD drawing (DWG), `module.pyc` → Python bytecode,
  `page.mht` → MIME HTML web page (MHT), `doc.fodt` → Flat OpenDocument text,
  `scene.gltf` → glTF 3D model (JSON), `cam.nef` → Nikon RAW photo,
  `stream.mts` → AVCHD video stream (MTS), `trail.obj` → Wavefront OBJ 3D
  model. All show "Name agrees" and the evidence line in the Overview tab.
  Preview: `paint.kra` and `part.3mf` give the ZIP entry list; `page.mht` gives
  text; `doc.fodt` opens in the reader (says "Empty OpenDocument" for the empty
  made file); `scene.gltf` and `trail.obj` give the hex fallback. No page
  errors (only a `favicon.ico` 404); no sideways scroll at 1280 × 800.
  Screenshot `shots/filecraft-13-build3-1280.png`; `docs/types-list.png` was
  taken again.
- Build 4: badge `Build 4`; extension list shows `491 extensions · 466 checked
  with a made test file · 25 name only`. 10 made files were given to the file
  input in the page (made in script): `people.dbf` → dBASE table (DBF),
  `pic.wbmp` → Wireless Bitmap (WBMP), `screen.fnt` → Windows bitmap font (FNT),
  `shot.iiq` → Phase One RAW photo, `doc.abw` → AbiWord document,
  `pic.svgz` → Compressed SVG image, `x.rds` → R data file (RDS), `x.rdata` →
  R data file, `x.orc` → R object cache, `plain.gz` → Gzip archive. All show
  "Name agrees" and the evidence line. No page errors (only the old
  `favicon.ico` 404); no sideways scroll at 1280 × 800. Screenshot
  `shots/filecraft-14-build4-1280.png`; `docs/types-list.png` was taken again.
- Build 5: badge `Build 5`; extension list shows `491 extensions · 477 checked
  with a made test file · 14 name only`. 11 made files were given to the file
  input in the page (made in script; the ZIP packages were made with the app's
  own ZIP maker): `track.mka` → Matroska audio, `report.pages` → Apple Pages
  document (ZIP package), `budget.numbers` → Apple Numbers spreadsheet (ZIP
  package), `talk.key` → Apple Keynote presentation (ZIP package),
  `book.ibooks` → Apple iBooks ebook, `letter.wps` → WPS Writer document,
  `shot.sr2` → Sony RAW photo (SR2), `backup.zpaq` → ZPAQ archive, `old.sit` →
  StuffIt archive, `new.sitx` → StuffIt X archive, `note.gpg` → OpenPGP data
  (GPG). All show "Name agrees" and the evidence line. No page errors except
  one 404 in the console (the old favicon fetch); no sideways scroll at
  1280 × 800. Screenshot `shots/filecraft-15-build5-1280.png`;
  `docs/types-list.png` was taken again.
- Build 6: badge `Build 6`; the Extension list window has All (491), ✓ Supported
  (477) and — Unsupported (14) buttons. All shows both section cards and 491
  rows; Supported shows the Supported card and 477 rows; Unsupported shows the
  Unsupported card and 14 rows. Every unsupported row shows an app that opens
  it and a next step (14 apps, 14 next steps). Search `sketchup` in Unsupported
  gives 1 row (`.skp`); group Disks gives 6 rows; `zzzz` gives the empty
  message. No sideways scroll, clipped button or row overflow at 1280 × 800 or
  600 × 900; all local assets 200; the console has only the old `favicon.ico`
  404 (plus a 401 from the browser extension, not the app). Screenshots
  `shots/filecraft-16-build6-all-1280.png`,
  `shots/filecraft-16-build6-unsupported-1280.png`,
  `shots/filecraft-16-build6-all-600.png` and
  `shots/filecraft-16-build6-unsupported-600.png`; `docs/types-list.png` was
  taken again (viewed: All at 1280, Unsupported at 1280 and 600).
- Build 7: badge `Build 7`; Extension list shows 216 "Apps that open it" lines
  (202 in Supported, 14 in Unsupported). `.png` → Photoshop, GIMP, Figma;
  `.jpeg` and `.tif` get the apps of their type; `.ts` TypeScript shows VS
  Code, Angular, Deno while `.ts` video has no app line; `.mod`, `.json` and
  `.tar` have no app line. Search `photoshop` in Supported gives 13 rows.
  Unsupported still shows 14 apps and 14 next steps. Footer links to the gist.
  No overflow at 1280 × 800 or 600 × 900; console only the old `favicon.ico`
  404. Screenshots `shots/filecraft-17-build7-supported-1280.png`,
  `shots/filecraft-17-build7-search-1280.png`,
  `shots/filecraft-17-build7-unsupported-1280.png` and
  `shots/filecraft-17-build7-unsupported-600.png`; `docs/types-list.png`
  retaken (viewed: Supported 1280, search 1280, Unsupported 600).
- Build 8: badge `Build 8`; extension list shows `498 extensions · 484
  supported · 14 unsupported`; 223 "Apps that open it" lines in All (209 in
  Supported, 14 in Unsupported). 7 made files were given to the file input:
  `page.asp` → Active Server Page (ASP), `site.aspx` → ASP.NET page (ASPX),
  `old.arc` → ARC archive, `mail.hqx` → BinHex archive (HQX), `clip.ra` →
  RealAudio, `beep.snd` → Sound audio (SND), `survey.dta` → Stata data file
  (DTA). All show the right type and "Name agrees"; the ASP evidence reads
  "Text with <% server code and an ASP directive or a Response/Request call".
  Search `stata` finds `.dta`. No overflow at 1280 × 800 or 600 × 900; only
  the old `favicon.ico` 404 in the console. Screenshots
  `shots/filecraft-18-build8-asp-1280.png` and
  `shots/filecraft-18-build8-all-600.png`; `docs/types-list.png` retaken
  (viewed: ASP overview 1280, extension list 1280, All 600).

- Build 9: badge `Build 9`; extension list shows `565 extensions · 508
  supported · 57 unsupported`; 290 "Apps that open it" lines in All (233 in
  Supported, 57 in Unsupported), 57 next steps in Unsupported. 30 made files
  were given to the file input: 10 byte files (wink.lnk, scan.dcm, map.shp,
  boot.evtx, mail.pst, mail.ost, cursor.ani, bank.sf2, align.bam, prof.icm)
  and 20 text files (key.ppk, disc.cue, files.desktop, site.url, refs.ris,
  money.qif, bank.ofx, gene.fasta, reads.fastq, water.mol, reads.sam,
  data.jsonld, hotkeys.ahk, app.applescript, tool.au3, old.bas, page.erb,
  site.jsp, prog.for, prog.f77). All 30 show the right type and "The name
  agrees". Search `vpk` shows the Valve pak row with its app and next step.
  No overflow at 1280 × 800 or 600 × 900; no console messages seen in the
  Build 9 checks. Screenshots `shots/filecraft-19-build9-all-1280.png`,
  `shots/filecraft-19-build9-unsupported-1280.png`,
  `shots/filecraft-19-build9-unsupported-600.png` and
  `shots/filecraft-19-build9-all-600.png`; `docs/types-list.png` retaken
  (viewed: extension list 1280, Unsupported 600).

- Build 10: badge `Build 10`; extension list shows `595 extensions · 531
  supported · 64 unsupported`; 320 "Apps that open it" lines in All (256 in
  Supported, 64 in Unsupported), 64 next steps in Unsupported. 24 made files
  were given to the file input (frame.dpx, cloud.e57, scan.las, model.u3d,
  game.woz, apple.a2r, stream.nsv, old.shn, survey.sav, winmail.tnef,
  map.gpkg, data.cdf, avatar.vrm, photo.mrw, book.xlsb, image.jpx,
  note.emlx, page.warc, lib.xpt, score.musicxml, subs.ttml, show.smil,
  record.mods, score2.mei). All 24 show the right type and "The name
  agrees". Search `mxl` shows the Compressed MusicXML row with its app and
  next step. No overflow at 1280 × 800 or 600 × 900; console only the old
  `favicon.ico` 404. Screenshots `shots/filecraft-20-build10-all-1280.png`,
  `shots/filecraft-20-build10-unsupported-1280.png` and
  `shots/filecraft-20-build10-unsupported-600.png`; `docs/types-list.png`
  retaken (viewed: extension list 1280, Unsupported 600).

- Build 11: badge `Build 11`; extension list shows `615 extensions · 544
  supported · 71 unsupported`; 340 "Apps that open it" lines in All (269 in
  Supported, 71 in Unsupported), 71 next steps in Unsupported. 13 made files
  were given to the file input (boot.evt, app.pf, crash.mdmp, heap.hdmp,
  dump.kdmp, help.hlp, bill.bom, edit.swp, view.nib, store.bcd, ntuser.hiv,
  lib.tlb, scrap.shs). All 13 show the right type and "The name agrees".
  Search `msc` shows the console row with its app and next step. No overflow
  at 1280 × 800 or 600 × 900; console only the old `favicon.ico` 404.
  Screenshots `shots/filecraft-21-build11-all-1280.png`,
  `shots/filecraft-21-build11-unsupported-1280.png` and
  `shots/filecraft-21-build11-unsupported-600.png`; `docs/types-list.png`
  retaken (viewed: extension list 1280, Unsupported 600).

- Build 12: badge `Build 12`; extension list shows `655 extensions · 583
  supported · 72 unsupported`; 380 "Apps that open it" lines in All (308 in
  Supported, 72 in Unsupported), 72 next steps in Unsupported. 41 made files
  were given to the file input: 40 new supported names (for example zeiss.czi,
  coolpix.nrw, galaxy.srw, epson.erf, leica.rwl, call.awb, movie.eac3,
  sample.8svx, song.rmid, clip.ivf, lib.ar, app.aab, pkg.appxbundle, game.nes,
  game.z64, game.v64, game.n64, disk.adf, disk.chd, game.cso, site.webloc,
  subs.idx, book.opf, book.fb3, disc.ccd, draw.vdx, sten.vsx, tmpl.vtx,
  addr.mab, deck.potx, deck.potm, slide.sldx, slide.sldm, addin.ppam,
  book.xlam, db.accda, users.mda, users.mdw, contacts.vcard, book.kf8) and
  notes.one. The 40 new supported names show the right type and "The name
  agrees"; notes.one shows the OneNote row as "Only the name says ..." (Name
  only). Search `OneNote` shows that row with its app and next step. No
  overflow at 1280 × 800 or 600 × 900; console had no errors. Screenshots
  `shots/filecraft-22-build12-all-1280.png`,
  `shots/filecraft-22-build12-unsupported-1280.png` and
  `shots/filecraft-22-build12-unsupported-600.png`; `docs/types-list.png`
  retaken (viewed: extension list 1280, Unsupported 1280 and 600).

- Build 14: local preview badge `Build 14`; 8 sample files load; sample PDF
  shows "The bytes say PDF document"; inline SVG favicon; no console errors;
  Extension list `682 extensions · 610 supported · 72 unsupported`, 682 rows,
  407 app lines; GitHub link in the list footer; no overflow at 600 × 900
  while the list is open. Live GitHub Pages site
  `https://xoxide101.github.io/filedetective/`: badge `Build 14`, 8 sample
  files, PDF verdict right, list `682 extensions · 610 supported · 72
  unsupported` (682 rows, 407 app lines), no console errors. Screenshot
  `shots/filecraft-24-build14-githubio-1280.png`; `docs/screenshot.png` (main
  app with the sample PDF in Preview) and `docs/types-list.png` retaken.

- Build 15 (real ZIP `Letterhead_8-5x11.zip` from the user): badge `Build 15`;
  Preview tab lists 2 entries; press `Letterhead_8.5x11.pdf` -> peek header
  `58 KB · PDF document`, `Save file` + `Close`, bar `Page 1 of 1 · 58 KB`,
  canvas 904 × 1163 with the page drawn; press `Letterhead_8.5x11.jpg` -> image
  2625 × 3375; `Save file` in each peek toast `Saved …` and the two downloads
  are byte-identical to the files in the ZIP (cmp); Convert -> "Unpack all
  files to a new ZIP" -> `Letterhead_8-5x11-files.zip` (1022 KB) with both
  files, byte-identical after unzip. No console errors. Screenshots
  `shots/filecraft-25-build15-zip-pdf-peek-1280.png` and
  `shots/filecraft-25-build15-zip-jpg-peek-1280.png` (viewed). The same ZIP
  on the live Pages site (Build 15): PDF peek draws the page (904 × 1163) and
  shows `Save file`; screenshot `shots/filecraft-25-build15-githubio-zip-pdf-1280.png`.

- Build 17 (made files): badge `Build 17`; `mystery.jpg` (PNG bytes) -> verdict
  "The bytes say PNG image … the file is mislabeled. Use the .png name.",
  `Name disagrees` pill, `Save as .png` button, Overview name check "Does not
  agree with the bytes — the bytes say .png"; press `Save as .png` -> toast
  `Saved mystery.png`, download byte-identical to the source (73 bytes).
  `data.html` (JSON bytes) -> JSON data, `.json`; `table.json` (CSV bytes) ->
  CSV table, `.csv`; `page.png` (HTML bytes) -> HTML page, `.html`; each shows
  **mislabeled** in the case list and the matching `Save as .ext` button, and
  `data.html` Convert tab lists "Save with the right name (.json)". `run.bash`
  with `#!/bin/bash` -> Shell script, "The name agrees (.bash)". No console
  errors. Screenshot `shots/filecraft-28-build17-mislabeled-1280.png` (viewed).
  A script also ran 13,982 sample/name pairs (each of the made test files
  against 23 wrong names): every pair that names another proven type is
  flagged, except ZIP containers named `.zip`, gzip data named `.gz`, PE
  programs named `.exe`, SQLite data named `.sqlite`, XML formats named
  `.xml`, text named with a generic text name (`.txt`, `.md`, `.csv`, `.py`
  and so on by name) and alias names.

- Build 16 (made page `bakery.html`): badge `Build 16`; Overview shows the
  file facts; Preview has Page / Clean / Source; Page renders the styled page
  in a 518 px sandboxed frame (orange header, hero grid, data-URI picture,
  table; script did not run); Clean has no page styles; Convert -> "Web page
  with styles (.html)" saves `bakery-safe.html` (no `<script>`, `<form>`,
  `action` or event handler; styles and the input kept). A ZIP holding the
  same page (`pagepack.zip`): press the entry -> page preview in the ZIP
  viewer with `Save file` + `Close`. No console errors. Screenshots
  `shots/filecraft-27-build16-html-page-1280.png`,
  `shots/filecraft-27-build16-html-clean-1280.png` and
  `shots/filecraft-27-build16-zip-html-page-1280.png` (viewed).

- Build 13: badge `Build 13`; extension list shows `682 extensions · 610
  supported · 72 unsupported`; 407 "Apps that open it" lines in All (335 in
  Supported, 72 in Unsupported), 72 next steps in Unsupported. 27 made files
  were given to the file input (track.dff, disk.dms, game.ipf, disk.2mg,
  tape.tzx, game.gba, map.shp, map.shx, map.kmz, old.qcow, install.swm,
  install.esd, mail.oft, draw.vss, draw.vst, kodak.kdc, kodak.dcr, mamiya.mef,
  hassy.fff, disc.mds, list.asx, list.xspf, map.osm, setup.inf, chain.p7b,
  req.csr, msg.pgp). All 27 show the right type and "The name agrees". No
  overflow at 1280 × 800 or 600 × 900; console had no errors. Screenshots
  `shots/filecraft-23-build13-all-1280.png`, `-all-600.png`,
  `-unsupported-1280.png` and `-unsupported-600.png`; `docs/types-list.png`
  retaken (viewed: extension list 1280, Unsupported 1280 and 600).

- Build 14: local preview badge `Build 14`; 8 sample files load; sample PDF
  shows "The bytes say PDF document"; inline SVG favicon; no console errors;
  Extension list `682 extensions · 610 supported · 72 unsupported`, 682 rows,
  407 app lines; GitHub link in the list footer; no overflow at 600 × 900
  while the list is open. Live GitHub Pages site
  `https://xoxide101.github.io/filedetective/`: badge `Build 14`, 8 sample
  files, PDF verdict right, list `682 extensions · 610 supported · 72
  unsupported` (682 rows, 407 app lines), no console errors. Screenshot
  `shots/filecraft-24-build14-githubio-1280.png`; `docs/screenshot.png` (main
  app with the sample PDF in Preview) and `docs/types-list.png` retaken.

- Build 15 (real ZIP `Letterhead_8-5x11.zip` from the user): badge `Build 15`;
  Preview tab lists 2 entries; press `Letterhead_8.5x11.pdf` -> peek header
  `58 KB · PDF document`, `Save file` + `Close`, bar `Page 1 of 1 · 58 KB`,
  canvas 904 × 1163 with the page drawn; press `Letterhead_8.5x11.jpg` -> image
  2625 × 3375; `Save file` in each peek toast `Saved …` and the two downloads
  are byte-identical to the files in the ZIP (cmp); Convert -> "Unpack all
  files to a new ZIP" -> `Letterhead_8-5x11-files.zip` (1022 KB) with both
  files, byte-identical after unzip. No console errors. Screenshots
  `shots/filecraft-25-build15-zip-pdf-peek-1280.png` and
  `shots/filecraft-25-build15-zip-jpg-peek-1280.png` (viewed). The same ZIP
  on the live Pages site (Build 15): PDF peek draws the page (904 × 1163) and
  shows `Save file`; screenshot `shots/filecraft-25-build15-githubio-zip-pdf-1280.png`.

- Build 18 (local library server, Chromium, 1280 × 800 and 600 × 900): badge
  `Build 18`; **File library** opens the page against a local Node server
  (SQLite 3.53.4 + FTS5, OCR engine `tesseract.js`). Scanned a made sample
  folder as **Documents** (5 files, one PNG receipt OCR'd by real
  `tesseract.js`): tree browse showed `Invoices` (3 files) and `Scans`
  (2 files) with totals; search `invoice 1042` showed the text, PDF and
  OCR receipt hits with marks; the Text window showed the OCR text. Storage
  showed totals, largest files and one duplicate group; **Open** on
  `menu.html` opened it in FileCraft with toast `Opened menu.html in
  FileCraft`, and returning to the library kept the search. A synthetic folder
  drop (nested `2026/Photos`, empty `2026/Empty`, `notes.txt`) made a source
  with the same tree and empty folder; searching `blue tent` found 2 files.
  After adding and deleting files on disk and pressing **Rescan**, search
  `zebra audit` found the new line and old hits for the deleted copy were
  gone. **All sources** search `zebra` found the file in Documents; export
  links were `/api/libraries/1/export?format=jsonl` and `?format=csv`
  (the requests returned 200 with the right filename and rows). No console
  errors; no sideways scroll at 600 × 900. Screenshots
  `shots/filecraft-29-build18-library-empty-1280.png`,
  `shots/filecraft-29-build18-library-browse-1280.png`,
  `shots/filecraft-29-build18-library-search-1280.png`,
  `shots/filecraft-29-build18-library-ocr-text-1280.png`,
  `shots/filecraft-29-build18-library-storage-1280.png`,
  `shots/filecraft-29-build18-library-dropped-1280.png`,
  `shots/filecraft-29-build18-library-dropped-search-1280.png`,
  `shots/filecraft-29-build18-open-from-library-1280.png`,
  `shots/filecraft-30-build18-library-600.png` and
  `shots/filecraft-30-build18-all-sources-600.png` (viewed).

- Build 19 (offline library page on live GitHub Pages): badge `Build 19`; **File library** shows the setup card, and the two export links are hidden; **Back to file detective** still loads 8 sample files. On the local preview host with the Node server, both export links show again. Screenshot `shots/filecraft-31-build19-live-offline-1280.png` (viewed). No sideways scroll. The page logs one 404 for `/api/health`, which is how it detects that there is no local server.

- Build 20 (ZIP `large-entry.zip`, 9.3 MB, made in the workspace, local preview and
  live GitHub Pages): entries `big-note.txt` (9.96 MB, deflated), `big-picture.png`
  (9.73 MB, stored) and `big-doc.pdf` (9.44 MB, padded). Before the fix, pressing
  `big-note.txt` showed `Entry is larger than the 8 MB safety limit.` (screenshot
  `shots/filecraft-32-build19-large-entry-error.png`). After the fix, Preview shows
  the text first line in `big-note.txt` (cut at 200 KB), draws the 1800 × 1800
  picture in `big-picture.png`, and draws page 1 of `big-doc.pdf`; no error message
  and no sideways scroll. Screenshot `shots/filecraft-32-build20-large-entry-note-1280.png`
  (viewed).

- Build 21 (dropped folders on the file detective, synthetic drop entries with
  `webkitGetAsEntry`): a folder tree with `ansel/2026/notes.txt`,
  `Contacts/ada.vcf`, `go/main.go`, an empty `Links` folder and a loose
  `loose.txt` added 4 files with their folder paths, no `Empty file` rows and
  no page errors. An empty folder tree showed `That folder is empty.` and
  added nothing. A folder with 205 files added the first 200 in name order
  (`big/note-000.txt` to `big/note-199.txt`) and showed the 200-file message.
  Screenshot `shots/filecraft-33-build21-folders-1280.png` (viewed).

- Build 22 (dropped folders as clickable rows on the file detective, synthetic
  drop entries with `webkitGetAsEntry`): a drop with folders `ansel` (with
  `2026/notes.txt`), `Contacts` (`ada.vcf`), an empty `Links`, `go`
  (`main.go`) and a loose `loose.txt` showed 5 items with `DIR` folder rows
  and no `Empty file` rows. Clicking `ansel` opened its folder view; clicking
  `2026` opened the nested folder and its breadcrumb; clicking `notes.txt`
  opened the inspector with name `ansel/2026/notes.txt` and added it to
  **Case files**; clicking `ansel` in the sidebar and its breadcrumb returned
  to the folder. `Contacts` showed `ada.vcf` and opened it; `Links` showed
  `This folder is empty.`. No page errors. At 600 × 900, no sideways scroll
  (document width 600). Screenshots
  `shots/filecraft-34-build22-folder-view-1280.png`,
  `shots/filecraft-34-build22-file-from-folder-1280.png` (viewed) and
  `shots/filecraft-34-build22-folder-view-600.png`.

- Build 23 (file tree, search and type filter, preview fit and archive
  preview): a synthetic folder drop showed `ansel` > `2026`, `root.txt`,
  `Contacts` > `ada.vcf`, `Links`, `go` and `loose.txt` as an indented tree;
  the `Contacts` twisty opened `ada.vcf`, search `notes` returned only
  `ansel/2026/notes.txt`, and the `Folders` type filter returned the folders.
  With the sample files, the PNG, PDF and DOCX opened on Preview with the
  report header hidden and a data row below; at 1280 × 800 the PDF canvas was
  388 × 502 (bottom 712) with the data row at 733–790, the DOCX reader was 350
  tall, and the PNG data row sat at 535–592. A made EPUB (`test-book.epub`)
  opened on Preview and showed `Chapter One` in the reader. A made ZIP named
  `watercolor-set.brush` (7 entries, 1.6 MB, with a 1600 × 1000 PNG) showed the
  picture centred at 776 × 485, the data row at 663–720 and the entry table at
  771; the tree row showed `BRUSH` and `ZIP archive`. No page errors. At
  600 × 900 no sideways scroll (document width 585), and pressing a file
  scrolled the preview into view. Screenshots
  `shots/filecraft-35-build23-tree-1280.png`,
  `shots/filecraft-35-build23-pdf-1280.png`,
  `shots/filecraft-35-build23-docx-1280.png`,
  `shots/filecraft-35-build23-image-1280.png`,
  `shots/filecraft-35-build23-epub-1280.png`,
  `shots/filecraft-35-build23-brush-1280.png` (all viewed) and
  `shots/filecraft-35-build23-pdf-600.png`,
  `shots/filecraft-35-build23-image-600.png`.

- Build 24 (Open file and Open folder): the top bar, start card and file tabs
  showed Open file and Open folder buttons. Pressing Open folder opened the
  hidden folder input (`webkitdirectory`). A folder-picker FileList for
  `ansel` with `2026/notes.txt`, `Contacts/ada.vcf` and `root.txt` made one
  root `ansel` folder in Case files, opened it in the report, expanded `2026`
  with its twisty, and pressing `notes.txt` opened it on Preview with the
  footer `ansel/2026/notes.txt` and location `ansel/2026`. At 600 × 900 no
  sideways scroll on the start card or after loading sample files.
  Screenshots `shots/filecraft-36-build24-folder-picker-1280.png`,
  `shots/filecraft-36-build24-open-file-preview-1280.png` and
  `shots/filecraft-36-build24-empty-600.png` (viewed).

- Build 25 (archive cards and brush type labels): made `photos.rar` (RAR v4
  bytes), `backup.7z` (7z bytes) and `watercolor.brushset` (ZIP with a
  1400 × 900 PNG) opened on Preview by default. RAR and 7z showed centred
  archive cards (`RAR archive`, `7-Zip archive`) with the data row below
  (RAR card 210 tall, data 362–420); the header was hidden. The `.brushset`
  row showed `BRUSH` and `BRUSHSET file · ZIP archive`, a 754 × 485 picture
  and the data row below (663–740). No page errors, no sideways scroll at
  1280. Screenshots `shots/filecraft-37-build25-rar-1280.png` and
  `shots/filecraft-37-build25-brushset-1280.png` (viewed).

- Build 26 (EPUB pictures and full path): a made EPUB with two chapters and
  PNG images at `OEBPS/Images/cover.png` and `OEBPS/Images/inline.png` (one
  linked as `../Images/cover.png`, one as a plain `Images/inline.png`)
  opened with both `<img>` pictures loaded as `data:image/png;base64,...`
  at 420 × 580 and 620 × 320. Overview showed File name `picture-test.epub`
  and Full path `OneDrive/_Books_To_Import/picture-test.epub` with Copy;
  Preview showed the same Full path with Copy, File, Type, Size, Location
  and Modified. At 1280 × 800 the EPUB data row ended at 788; PDF data row
  786; DOCX data row 687; image data row 648. At 600 × 900 no sideways
  scroll (document width 585). Screenshots
  `shots/filecraft-38-build26-epub-images-1280.png`,
  `shots/filecraft-38-build26-path-overview-1280.png` and
  `shots/filecraft-38-build26-pdf-path-1280.png` (viewed).

- Build 27 (named File library databases): server API checks and browser
  checks on the local server (`/tmp/fc-db-live-data`). API: created
  `OneDrive Work` (`onedrive-work`) and `Rare Folder` (`rare-folder`), scanned
  separate folders into each, saw separate library lists, blocked a duplicate
  name (409), removed `Rare Folder` (switched to `onedrive-work`, directory
  deleted), refused to remove `default` (400), and reopened the server with
  `onedrive-work` data still present. Browser: created `OneDrive Work` from
  the name box, added source `Docs A`, reloaded and saw the same database and
  source; created `Rare Folder` (empty), added `Rare B`, switched back and
  saw only `Docs A`; removed `Rare Folder` and the page switched to Default;
  export links carried `db=onedrive-work`; Open on `alpha.txt` opened it in
  FileCraft. A missing saved name (`gone-db`) fell back to Default. At
  600 × 900 no sideways scroll (document width 585). Screenshots
  `shots/filecraft-39-build27-db-created-1280.png`,
  `shots/filecraft-39-build27-db-removed-1280.png`,
  `shots/filecraft-39-build27-db-open-file-1280.png` and
  `shots/filecraft-39-build27-db-600.png` viewed.

- Build 28 (Rename current): API checks renamed `onedrive-work` to
  `Rare Archive`, blocked a duplicate name (409), an empty name (400), a
  61-character name (400), renaming Default (400) and a missing database
  (404), trimmed spaces, and kept the new name after a server restart.
  Busy checks on a 6000-file scan: switching, creating and deleting the
  active database returned 409 while polling the active database returned
  200; after the scan, alternating requests for two databases returned their
  separate lists. Browser (local server, 1280 × 800 and 600 × 900):
  created `OneDrive Work`, added source `Docs A`, renamed it to `OneDrive
  Archive` and kept the same slug, source and file; reloaded and still had
  `OneDrive Archive` and `Docs A`; a duplicate rename (`second db` → 409)
  showed the error and kept the old name; canceling the prompt kept the
  name; Default disabled Rename current and Remove current; at 600 × 900
  no sideways scroll (document width 585). Screenshots
  `shots/filecraft-40-build28-renamed-1280.png` and
  `shots/filecraft-40-build28-600.png` viewed.

- Build 29 (Databases section, store selected items, pull again, Google
  Drive): server API checks with a synced-style Google Drive folder: created
  `Everything` and scanned `Google Drive` kind (5 files), created `Work` and
  `Projects`, pulled folder `Docs` + `top.txt` into `Work` (3 files), pulled
  `second.txt` into `Projects` (1 file), search and browse stayed separate,
  repeated Store merged the selection, rescan of the first database saw 6
  files, and `Pull again` in `Work` raised it to 4 files including the new
  `Docs/new.txt`; rescan of a pulled source was refused (400); missing
  origin kept the copy (404); raw file read worked in the target database;
  data stayed after a server restart. Windows suggestion check returned
  `G:\My Drive`, `G:\Shared drives` and OneDrive. Browser (local server,
  1280 × 800 and 600 × 900): saw the Databases section, scanned the Google
  Drive-kind folder in `Everything` (5 files); selected folder `Docs` and
  file `top.txt`, pressed Store to `Work`; right-clicked `second.txt` and
  chose `Projects`; `Work` showed `Pulled from "Everything" / Google Drive`
  with 3 files and only `Docs` + `top.txt` at root; `Docs` opened with
  `Sub` + `a.txt`; `Projects` showed `second.txt`; after rescan in
  `Everything`, search for `delta` in `Work` found 0; `Pull again` found
  `Docs/new.txt` and `Work` had 4 files; at 600 × 900 no sideways scroll
  (document width 585). Screenshots
  `shots/filecraft-41-build29-select-1280.png`,
  `shots/filecraft-41-build29-work-pulled-1280.png`,
  `shots/filecraft-41-build29-pulled-again-1280.png` and
  `shots/filecraft-41-build29-mobile-600.png` viewed.

- Build 30 (browser storage default, database file in added folder, server
  optional): browser checks on the preview host, 1280 × 800 and 600 × 900.
  First open made `My browser (Chrome-DX97)` as the default; Save now, Set as
  default and Clear data showed, and the server-only Kind, path, OCR and Scan
  controls were hidden. Added folder `My Drive` through the Choose folder
  input path (4 files), searched `banana` (found `Docs/Sub/b.txt`) and opened
  it in FileCraft. Made `Field Work`; with a test directory handle, Add folder
  `Project Folder` (2 files) wrote `FileCraft-field-work-Chrome-DX97.filedb.json`
  inside the folder with database name `Field Work` and 2 files; the source
  bar showed the file name. Save now rewrote the file; Set as default showed
  `Field Work (default)` and stayed after reload; Clear data removed its
  sources; removing the old default `My browser (Chrome-DX97)` fell back to
  `Field Work`. Switch to Local server mode showed SQLite + FTS5 and the
  server databases; switch back kept the browser databases. At 600 × 900 no
  sideways scroll (document width 585). Screenshots
  `shots/filecraft-42-build30-browser-mode-1280.png`,
  `shots/filecraft-42-build30-fieldwork-dbfile-1280.png` and
  `shots/filecraft-42-build30-browser-mobile-600.png` viewed.

- Build 31 (browser library follow-through): preview browser checks, 1280 ×
  800. Made databases `Work`, `Archive` and `Third`. In `Work`, added
  `Shared Folder` with a test directory handle that also held
  `FileCraft-shared-other-Chrome-OTHER.filedb.json`: only
  `FileCraft-work-Chrome-USH6.filedb.json` was written, the other browser's
  file was unchanged and not indexed, and 4 files were indexed. Stored folder
  `Docs` + `top.txt` in `Archive` (3 files); in `Archive`, search `banana`
  opened `Docs/Sub/b.txt`. Stored `Docs` from the pulled copy in `Third` (2
  files); in `Third`, search `banana` opened `b.txt` through the pull chain.
  Added `Docs/Sub/new.txt` and rescanned `Work` (5 files); Pull again in
  `Archive` (4 files) and in `Third` (3 files); `new.txt` opened in `Third`
  with text `delta new text`. Export for AI and CSV held `new.txt`; the page
  made a CSV Blob (`text/csv`, 94 B after source removal) and clicked an
  anchor with `filecraft-catalog.csv`. Renamed `Third` to `Third Copy`,
  removed its source, and reload kept `Work`, `Archive` and `Third Copy` with
  `My browser` as the default. No page errors. Screenshots
  `shots/filecraft-44-build31-pull-chain-1280.png` and
  `shots/filecraft-44-build31-renamed-1280.png` viewed.

- Build 32 (Database files manager and Analysis tab): preview browser checks,
  1280 × 800 and 600 × 900. In browser mode: New master made `Master Lab`;
  Add folder with an in-page directory handle wrote
  `FileCraft-master-lab-Chrome-USH6.filedb.json` and indexed 6 files (698 KB);
  folder file Save, Rename to `Folder-Audit.filedb.json`, Load from file,
  Delete and Save again worked; Save copy made a `filecraft-browser-master`
  Blob (4,033 bytes, 6 files) and clicked an anchor with
  `FileCraft-master-lab-Chrome-USH6.master.filedb.json`; Rename DB, New master
  `Second Master`, Set as master, Load / Use, Delete `Third Copy`, Load file
  as database (master copy and folder file) worked. Analysis showed treemap,
  folder tree with percent bars, types, ages, largest and oldest; extension
  `txt` + older than 30 days gave 1 file (`old.txt`, 9 B); Clear restored
  698 KB; a rescan after adding `Docs/third.pdf` showed Added 1 (+11.7 KB) in
  Compare; Delete snapshot cleared it; Download HTML report made a 3,349-byte
  HTML Blob and clicked `filecraft-space-report.html`; a treemap file tile
  opened `new.txt` in FileCraft. At 600 × 900 no sideways scroll (document
  width 585). Server mode (local Node server, fresh data): Database files
  listed `Default` (MASTER DB) and `Work` with Load / Use, Rename, Delete;
  renamed `Work` to `Work Two` and deleted it; Analysis showed 6 files,
  68.4 KB; `txt` + older than 30 days gave `old.txt`; saved snapshots,
  rescanned after adding `newscan.txt`, and Compare showed Added 1
  (`Docs/newscan.txt`, +25 B); HTML report held `newscan.txt`. No page errors.
  Screenshots viewed: `shots/filecraft-46-build32-files-modal-1280.png`,
  `shots/filecraft-46-build32-analysis-1280.png`,
  `shots/filecraft-46-build32-analysis-compare-1280.png`,
  `shots/filecraft-46-build32-analysis-mobile-600.png` and
  `shots/filecraft-46-build32-server-analysis-full-1280.png`.

- Build 33 (tabs, Quick access, views, Quick search, preview, Compare folders):
  preview browser checks, 1280 × 800 and 600 × 900. Server mode: New tab opened
  a second tab at the source root; double-click renamed it `Docs tab`; Pin tab
  showed ★ and hid ×; unpin showed ×; close left one tab; dragging the second
  tab onto the first changed the order. Pin folder added `Disk Test` and
  `Disk Test / Docs`; a pin opened `Docs`; pins and tabs stayed after a reload.
  Grid view showed 4 cards; List view returned to rows. Ctrl+K and Alt+Space
  opened Quick search with sources and actions; `2+2*2` gave `= 6` and copied
  `6`; `ext:txt` found 7 text files; `analysis` ran Go to Analysis; `compare`
  opened Compare folders. Compare Disk Test against Other Disk showed 7 files:
  Different 1 (`newscan.txt` 25 B vs 999 B), Left only 4, Right only 1
  (`rightonly.txt`), Same 1 (`top.txt`); Select left differences selected 5
  files and showed the selection bar. Preview on `old.txt` showed text `old file
  content here`; Next showed `big.bin` facts, Prev returned to `old.txt`; Space
  on the focused name button opened `newscan.txt` text, Space closed it.
  `ext:txt` in the Search box returned 4 text files. Browser mode: `ext:txt`
  returned 6 text files after a browser backend fix; Preview showed `old notes`;
  Compare Docs against the same source path Docs showed 6 same files; at
  600 × 900 no sideways scroll (document width 585). No page errors.
  Screenshots viewed: `shots/filecraft-47-build33-grid-1280.png`,
  `shots/filecraft-47-build33-compare-result-1280.png`,
  `shots/filecraft-47-build33-preview-1280.png` and
  `shots/filecraft-47-build33-browser-grid-mobile-600.png`.

- Build 34 (Downloads tab on the local server): a direct Node test of
  `server/downloads.js` against a local Range server passed: a 700 KB file used
  4 connections and matched SHA-256; a wrong expected SHA-256 ended in error
  and kept the file; pause at part of the file and resume completed with the
  same bytes; a `library:<id>` target saved in the source root; with `maxActive`
  1 the second download waited as queued; cancel removed the part files; after
  `close()` a new manager resumed the saved parts and completed with the same
  bytes. Preview browser checks on the local server, 1280 × 900 and 600 × 900:
  Downloads tab showed the link form, three save targets (`Downloads folder`,
  `Disk Test`, `Other Disk`), settings and the list; `sample.bin` (1.5 MB)
  completed with 4 Range connections, `SHA-256 matches`; `slow.bin` was paused
  at 28.1% and resumed to Complete at 100% (same SHA-256 as the source file);
  `bad.bin` with a wrong expected SHA-256 showed Error with `SHA-256 does not
  match the expected value`, `Retry` and `Remove record`, and the file stayed
  in the folder; a missing link showed `The site answered 404 Not Found.`;
  `norange.txt` completed with 1 connection; a download to `Disk Test` saved
  `/tmp/fc-b32-files/dl-intest.bin` and appeared in the source by search after
  the automatic scan; Download settings saved max 3 and 2 connections; Cancel
  and Remove record worked; at 600 × 900 document width was 585; browser mode
  showed the local-server note and the `Use Local server` button. No page
  errors. Screenshots viewed: `shots/filecraft-48-build34-downloads-1280.png`
  and `shots/filecraft-48-build34-downloads-mobile-600.png`.

- Build 35 (first-run setup and databases from folders): direct server API
  test with a made home folder holding `Documents`, `OneDrive` and
  `Google Drive` passed: fresh data folder reported `firstRun: true`;
  `POST /api/setup/first-run` returned 201 with `My Documents` at the Documents
  path, scanned 2 files and search found `hello.txt`; health then reported
  `firstRun: false`; a second call returned `already: true`. Creating database
  `QNAP Storage` with two folders returned 201, switched to it and scanned both
  folders; `GET /api/databases?details=1` listed the sources in Default and
  QNAP Storage; `POST /api/databases/qnap-storage/folders` added one folder and
  skipped a duplicate (202, added 1, skipped 1); adding to `default` from
  another database switched back to Default and scanned the new folder; a
  missing folder path returned 400 and created no database; a fresh data
  folder with no Documents folder returned `added: 0` with the message and then
  `firstRun: false`. Preview browser checks on the local server with a made
  home folder: after clearing this browser's saved library data, File library
  opened in browser mode; Local server showed `My Documents` added and scanned
  (2 files) and Browse opened on it; the first-run toast said `First setup:
  added My Documents (…). Scanning now.` Database files showed Default with
  `My Documents` and its path. New database with folders listed Documents,
  OneDrive and Google Drive; adding four made QNAP folders and creating
  `QNAP Storage` made 4 sources and scanned them; `Cloud Sync` made from
  OneDrive and Google Drive made 2 sources; Add folders… on `QNAP Storage`
  while `Cloud Sync` was current switched to it, added OneDrive and skipped
  QNAP1-Photos (toast `Added 1 folder to "QNAP Storage" (1 already there).`);
  the manager listed folders and paths for all three databases; at 600 × 900
  document width was 585; in browser mode the new-database and add-folders
  buttons were hidden and the manager still listed the browser databases. No
  page errors. Screenshots viewed:
  `shots/filecraft-49-build35-db-builder-1280.png`,
  `shots/filecraft-49-build35-db-manager-1280.png` and
  `shots/filecraft-49-build35-firstrun-1280.png`.

- Build 36 (Create and use button and database hint): preview browser checks,
  1280 × 800, browser mode on a static host. The database row showed the
  **Create and use** button (was Save and use), the placeholder `New database
  name` and the hint `Adding a folder saves its files here. New database
  starts empty; earlier databases keep their files.` Made `B36 Files`, added
  `MyFolder` with 2 text files and saw the toast `Created and using database
  "B36 Files". It starts empty; earlier databases keep their files.`; the
  page showed 1 source, 2 files. Made `B36 Empty`; it showed 0 sources and
  0 files and its toast named the new database; Database files showed `B36
  Empty` with 0 folders · 0 files and `B36 Files` with 1 folder · 2 files
  (`MyFolder`). Picked `B36 Files` in the Database list again: both files were
  back; Save now showed `Saved "B36 Files" in this browser.`; Save copy showed
  `Saved a copy: FileCraft-b36-files-Chrome-TF5W.master.filedb.json` and
  `exportDatabase` gave a `filecraft-browser-master` text with 1 library
  (`MyFolder`, 2 files), 2 files and 1791 bytes. A second database with the
  same name gave `A database named "B36 Toast" already exists. Pick it from
  the list.` and kept the current database. No page errors. Screenshot
  viewed: `shots/filecraft-50-build36-browser-db-bar-1280.png`.

- Build 37 (old database named after Create and use): preview browser checks,
  1280 × 800, browser mode on a static host. Made `C37 Files` from `B36 Files`
  and saw the toast and hint name `"B36 Files" keeps its files; pick it in the
  Database list to see them.`; added `C37Folder` with 2 files (1 source,
  2 files). Made `C37 Empty` and saw the toast and hint name `"C37 Files"`
  keeping its files; the new database showed 0 sources and 0 files. Made
  `C37 Empty2` from the empty database and saw `"C37 Empty" is still in the
  Database list.` in the toast and hint. Picked `C37 Files` in the Database
  list: both files were back (1 source · 2 files) and the hint returned to
  `New database starts empty; earlier databases keep their files.`; switching
  to `C37 Empty` also showed the generic hint (old-database note cleared). No
  page errors. Screenshot viewed:
  `shots/filecraft-51-build37-old-db-named-1280.png`.

- Build 38 (database link between the two pages): preview browser checks,
  1280 × 820, browser mode on a static host. On load the bar showed
  `Library database: "C38 Target" · this browser · 2 sources · 3 files ·
  11 bytes · Case files are not saved here until you add them.`; an opened
  case folder `CheckFolder` showed **Add folder to "C38 Target"** with title
  `Save all files in this folder into database "C38 Target" (this browser).
  Case files stay here for inspection.`; adding the `sub` subfolder gave toast
  `Added "sub" to database "C38 Target" (1 file). Open the File library to
  search it.` and bar counts `3 sources · 4 files · 19 bytes`. The bar's
  **Add folder to database…** with the browser folder picker hidden clicked the
  hidden folder input; adding `BarFolder` through it gave toast `Added
  "BarFolder" to database "C38 Target" (1 file). …` and `2 sources · 3 files
  · 11 bytes`. Opening the library from the bar hid the bar and showed `Add a
  source to "C38 Target"`, hint `Saves into database "C38 Target" in this
  browser (Chrome-TF5W). …`, drop text `Drop a folder here to save it into
  database "C38 Target". …`, hidden **Choose folder…**, source `C38Folder ·
  Browser folder · 2 files`, and the Build 37 old-database note. Created
  `C38 Empty3`: empty message `No sources yet in "C38 Empty3". Press Add
  folder… on the left …`, heading and hint named `C38 Empty3`, toast named
  `C38 Target` keeping its files. Added `LibFolder` in the library: toast
  `Added "LibFolder" to database "C38 Target" (2 files). …`; switching back
  to `C38 Target` and closing the library showed `Library database: "C38
  Target" · this browser · 3 sources · 4 files · 19 bytes …`. Reload showed
  the saved counts before the library was opened. No page errors. Screenshots
  viewed: `shots/filecraft-52-build38-file-detective-db-bar-1280.png`,
  `shots/filecraft-53-build38-library-target-db-1280.png`.
- Build 38 (Local server mode): local Node server (`--port 3000 --data` to a
  temporary folder) through the preview host, 1280 × 820. Bar showed
  `Library database: "Default" · local server · 0 sources · 0 files …`;
  created `C38 Server DB` (toast named `Default`; heading, drop text and empty
  message named `C38 Server DB`; **Choose folder…** stayed visible; scan
  button `Scan folder`); after closing the library the bar showed `Library
  database: "C38 Server DB" · local server …`. **Add folder to database…**
  (folder picker hidden, folder input) added `ServerFolder` with 2 files and
  2 folders: toast `Added "ServerFolder" to database "C38 Server DB" (2
  files). …`, bar `1 source · 2 files · 17 bytes`, API libraries list
  `{name: "ServerFolder", files: 2, folders: 2, status: "ready", source:
  "upload"}`. Open folder `SrvCase` (2 files) → **Add folder to "C38 Server
  DB"** gave toast `Added "SrvCase" to database "C38 Server DB" (2 files).
  …`, bar `2 sources · 4 files · 22 bytes`, API showed both sources ready. No
  page errors.

- Build 39 (case files tree, right-click databases and temp items): preview
  browser checks, 1280 × 820, browser mode on a static host. Loaded the 8
  sample files: all rows showed a yellow **Temp** badge, the sidebar note said
  `8 temp items not in a database. Right-click to put them in a database (in
  use: "C38 Target").` and the bar said `Active database: "C38 Target" · this
  browser · 3 sources · 4 files · 19 bytes · Temp items: 8 — right-click a
  case file to put it in a database.` A synthetic folder `TreeRoot` (a.txt,
  sub/b.txt, sub/c.txt, sub/deep/d.txt) opened expanded with nested rows.
  Clicked, Ctrl+clicked and right-clicked two sample rows: the menu said `2
  selected items`, `Put into database · in use: "C38 Target"`, and listed
  the other databases. **Put in "C38 Target"** gave toast `Put 2 items in
  database "C38 Target" (2 files).`, green badges `in "C38 Target"`, temp
  note down to 6 and bar counts `5 sources · 6 files · 24 KB`. Right-click
  `sub` → **Put in "C38 Empty3"**: toast `Put 1 item in database "C38
  Empty3" (3 files).`, badge on `sub` `in "C38 Empty3"`, active database
  stayed `C38 Target`. Right-click `b.txt` → put in `C38 Target` (1 file) and
  badge on the file row. Right-click `TreeRoot` → put in `C38 Target` (4
  files), root badge `in "C38 Target"`, folder view pill `In "C38 Target"`,
  temp note 8. Right-click on the empty sidebar area and **Databases…**:
  menu `Databases`, `In use (active)`, `✓ "C38 Target" · this browser`,
  other databases, `New database…`, `Put temp items in "C38 Target"`,
  `Delete temp items…`. **New database…** (name `B39 Fresh DB`) gave toast
  `Created and using database "B39 Fresh DB". It starts empty.`, bar
  `Active database: "B39 Fresh DB" · this browser · 0 sources · 0 files · 0
  bytes · Temp items: 8 …`, and the menu then showed `B39 Fresh DB` as
  active. **Put temp items in "B39 Fresh DB"** gave toast `Put 8 items in
  database "B39 Fresh DB" (8 files).`, all badges `in "B39 Fresh DB"`,
  temp note `All case files are in a database. In use: "B39 Fresh DB".`,
  bar `8 sources · 8 files · 33 KB · No temp items.`, and the beforeunload
  event was not prevented. Switching the active database from **Databases…**
  to `C38 Target` gave toast `Using database "C38 Target".`; badges stayed
  `in "B39 Fresh DB"`. Opening the library showed `B39 Fresh DB` selected in
  the database list, heading `Add a source to "B39 Fresh DB"`, totals `8
  sources · 8 files · 32.5 KB`; closing the library put the bar back.
  **Clear all** with confirm Cancel kept 8 rows; with confirm OK cleared the
  tree, showed the empty state, kept the bar, hid the temp note, and the
  beforeunload event was not prevented. **Delete temp items…** with confirm
  Cancel kept 8 rows; with confirm OK cleared them. **New database and put
  here…** (name `B39 Combined DB`) gave toast `Created and using database
  "B39 Combined DB". Items put in it.`, bar `1 source · 1 file · 24 KB`,
  badge `in "B39 Combined DB"`. Keyboard: a click left focus on the row
  (key `r|1`), Shift+F10 and the Menu key opened the row menu, Esc closed it
  and returned focus to the row, ArrowDown selected and focused
  `garden-notes.txt`. Right-click on a folder view row opened `sub (folder)`
  and highlighted the folder view row and the tree row; **Open folder** on
  `sub` showed `sub` in the pane and selected its tree row. The beforeunload
  event was prevented while temp items existed (the test browser does not
  show the real leave-page dialog). No page errors. Screenshots viewed:
  `shots/filecraft-54-build39-tree-ctx-menu-1280.png`,
  `shots/filecraft-56-build39-tree-saved-badges-1280.png`,
  `shots/filecraft-57-build39-db-menu-1280.png`,
  `shots/filecraft-59-build39-all-saved-1280.png`,
  `shots/filecraft-60-build39-folder-view-selected-1280.png`.
- Build 39 (Local server mode): local Node server (`--port 3000 --data` to a
  temporary folder) through the preview host. Bar showed `Active database:
  "Default" · local server · 0 sources · 0 files · 0 bytes · No temp items.`;
  **Databases…** showed `✓ "Default" · local server` and `New database…`;
  created `B39 Server DB` (toast `Created and using database "B39 Server
  DB". It starts empty.`, bar named it with 0 sources). Loaded the 8 sample
  files, right-clicked `holiday-photo.png` (`Put into database · in use:
  "B39 Server DB"`, `Put in "B39 Server DB" (active)`) and put it in: toast
  `Put 1 item in database "B39 Server DB" (1 file).`, badge `in "B39 Server
  DB"`, bar `1 source · 1 file · 24 KB · Temp items: 7 …`. No page errors.
- Build 40 (Temp that stays, Empty database and Empty temp): preview browser,
  1280 × 820, browser mode on a static host with fresh storage. First open:
  bar `Active: Temp — this browser (Chrome-7EVW) · this browser · 0 temp
  items kept in this browser. Make a database to keep items in a named
  place.` and **Add folder to database…** disabled. **Try sample files**:
  8 rows, all **Temp**; note `8 temp items kept in this browser (Temp) …`;
  Temp store held 8 file records with blobs. Reload: the same 8 rows came
  back as Temp and `holiday-photo.png` opened in Preview. **Databases…**
  menu: `In use (active)`, `✓ Temp — this browser (Chrome-7EVW) · this
  browser · 8 temp items`, the Temp line, `New database…`, `Empty temp (8)…`.
  **New database…** `B40 Work`: bar switched to `Active database: "B40 Work"
  · this browser · 0 sources · 0 files · 0 bytes · Temp items: 8 (kept in
  this browser)`. Row menu for `garden-notes.txt`: `Put in "B40 Work"
  (active)`, `New database and put here…`, the Temp line, `Remove from case
  files`, `Clear selection`. **Put in "B40 Work"**: green badge, bar `1 source
  · 1 file · 200 bytes · Temp items: 7 (kept in this browser)`, Temp store
  record `B40 Work:b40-work`; reload kept 1 green and 7 Temp badges. A made
  folder `tmp-b40-folder` (alpha.txt, sub/beta.csv with
  `webkitRelativePath`) saved as a folder record; reload restored the folder,
  it expanded to `sub` and `alpha.txt`, and `beta.csv` opened as `CSV table ·
  text/csv · 12 bytes`. **Empty "B40 Work"…**: dialog named `1 source, 1 file
  and 200 bytes` with `Cancel`, `Save a copy first`, `Empty "B40 Work"`;
  **Save a copy first** showed `Saved the copy
  FileCraft-b40-work-Chrome-7EVW.master.filedb.json to your Downloads folder.`
  (the preview download event did not fire). **Empty "B40 Work"**: bar `0
  sources · 0 files · 0 bytes · Temp items: 9 …`, the saved row went back to
  Temp, Temp store `savedTo` cleared. **Empty temp…** dialog: `9 temp items
  are kept in this browser only …` with `Cancel`, `Put all in "B40 Work"
  first`, `Empty temp`; **Put all in "B40 Work" first** made 9 sources · 10
  files · 33 KB, all rows green, the dialog then said `There are no temp
  items left.` with only `Cancel` and the note `Temp items are now in "B40
  Work". …`. Added a made file `newtemp.txt`: `Temp items: 1`; reload kept 8
  green rows and 1 Temp row; **Empty temp…** with `Empty temp` removed only
  that row (8 green rows and 8 Temp records stayed). The × button removed a
  Temp row and its Temp record (9 → 8). **Clear all** confirm `Clear all case
  files? 8 temp items are kept in this browser only and will be removed. Files
  and folders on disk do not change.` emptied the list and the Temp store;
  reload stayed empty. An old default record named `My browser (Chrome-7EVW)`
  was renamed to `Temp — this browser (Chrome-7EVW)` on reload. In the File
  library the Database list showed `Temp — this browser (Chrome-7EVW)`, the
  button was `Empty…`; **Empty…** with confirm OK gave toast `Emptied "B40
  Work".`, totals `0 sources · 0 files · 0 B`, and after **Back to file
  detective** the rows were Temp again. No page errors. Screenshots viewed:
  `shots/filecraft-62-build40-temp-db-menu-1280.png`,
  `shots/filecraft-65-build40-folder-restored-1280.png`,
  `shots/filecraft-67-build40-empty-db-dialog-1280.png`,
  `shots/filecraft-70-build40-empty-temp-dialog-1280.png`.
- Build 40 (Local server mode): local Node server (`--port 3000 --host
  0.0.0.0 --data` to a temporary folder) through the preview host. Bar
  `Active database: "Default" · local server · 0 sources · 0 files · 0 bytes
  · No temp items.`; loaded 8 sample files → `Temp items: 8 (kept in this
  browser)`, Temp store 8. Created `B40 Server DB`; row menu listed `Put in
  "B40 Server DB" (active)` and `Put in "Default"`; **Put in "B40 Server
  DB"** gave `1 source · 1 file · 200 bytes · Temp items: 7 …`; reload under
  server mode restored 8 rows with 1 green and 7 Temp badges. **Empty "B40
  Server DB"…** (counts shown after `?details=1`): **Save a copy first**
  showed `Could not save a copy: Save a copy works for browser databases. In
  local server mode, the database file is on disk in the server data
  folder.`; **Empty "B40 Server DB"** deleted the server source: bar `0
  sources · 0 files · 0 bytes · Temp items: 8 …`, row back to Temp. Switched
  to `Default`, put `holiday-photo.png` in it: menu showed `✓ "Default" ·
  local server · 1 source · 1 file`, `B40 Server DB · 0 sources · 0 files`,
  and the Empty dialog named `1 source, 1 file and 24 KB`; **Cancel** closed
  it. No page errors.

- Build 41 (Clean names): preview browser, Chromium 159 on a static host,
  browser mode, at 1280 x 860. Loaded made files `請求書 2024年3月.txt`,
  `data: bad?name*.txt`, `café résumé.txt`, `Отчёт за год.txt` and
  `downloads.zip` (entries `写真/`, `写真/ファイル 1.txt`, `报告?.txt`,
  `notes.txt`, `фото/снимок.txt`), then a made folder `旅行写真` with
  `写真.txt`, `sub/説明.txt`, `ok.txt`. **Clean names…** dialog: summary `11
  names will change: 5 in Case files · 2 inside folders (new ZIP) · 4 inside
  ZIP archives (5 files in the new ZIP). 3 other names are already clean.`;
  rows `請求書 2024年3月.txt → qing qiu shu 2024 nian 3 yue.txt`, `data:
  bad?name*.txt → data bad name.txt`, `café résumé.txt → cafe resume.txt`,
  `Отчёт за год.txt → Otchyot za god.txt`, `旅行写真 → lu xing xie zhen`;
  inside folders `旅行写真/sub/説明.txt → lu xing xie zhen/sub/shuo ming.txt`,
  `旅行写真/写真.txt → lu xing xie zhen/xie zhen.txt`; inside ZIP `写真/ →
  xie zhen/`, `写真/ファイル 1.txt → xie zhen/fairu 1.txt`, `报告?.txt → bao
  gao.txt`, `фото/снимок.txt → foto/snimok.txt`. With a made `Translator`
  stub (the real model download in the preview browser did not finish) the
  English words radio gave `Invoice March 2024.txt`, `Annual report.txt`,
  `Travel Photos`, `Travel Photos/sub/Explanation.txt`, `Travel
  Photos/Photo.txt`, `Photo/File 1.txt`, `Report.txt`, `Photo/Photo.txt`.
  Unchecking `Also clean the names of files inside ZIP archives` gave `5
  names will change: 5 in Case files`. **Rename in Case files**: toast
  `Renamed 5 items in Case files. Files on disk keep their old names.`; the
  sidebar and the Temp store showed the new names; reload kept them. After
  that the dialog listed only `Inside folders — new ZIP only (2)` and `Inside
  ZIP: downloads.zip (4 of 5)` with **Cancel** and **Save clean copies
  (ZIP)**; unchecking the ZIP box showed `No names in Case files change. Turn
  on "Also clean the names of files inside ZIP archives" …`. **Save clean
  copies (ZIP)**: toast `Saved clean-file-names.zip (8 files, 1.3 KB) to
  Downloads.`; the captured Blob was a ZIP with `qing qiu shu 2024 nian 3 yue.txt`,
  `data bad name.txt`, `cafe resume.txt`, `Otchyot za god.txt`, `downloads.zip` (inside: `xie zhen/`, `xie zhen/fairu 1.txt`,
  `bao gao.txt`, `notes.txt`, `foto/snimok.txt`) and the `lu xing xie zhen/`
  files `ok.txt`, `sub/shuo ming.txt`, `xie zhen.txt`. With `Translator`
  deleted the dialog showed the English words radio disabled and the note
  `This browser has no built-in translator…`. Convert tab for `請求書
  2024年3月.txt`: `Save a copy with a clean name (qing qiu shu 2024 nian 3
  yue.txt)` gave toast `Saved qing qiu shu 2024 nian 3 yue.txt`; with the
  stub `Save a copy with an English name (translated on this device)` gave
  `Saved Invoice March 2024.txt`. Convert tab for `downloads.zip`: `New ZIP
  with clean file names` gave `downloads-clean.zip` with entries `xie zhen/`,
  `xie zhen/fairu 1.txt` (content `photo one`), `bao gao.txt`, `notes.txt`,
  `foto/snimok.txt`; `New ZIP with English file names` (stub) gave unique
  English names. No page errors. Screenshots viewed:
  `shots/filecraft-75-build41-clean-convert-1280.png`,
  `shots/filecraft-77-build41-clean-dialog-fixed-1280.png`,
  `shots/filecraft-78-build41-clean-dialog-words-1280.png`,
  `shots/filecraft-81-build41-clean-dialog-after-rename-1280.png`,
  `shots/filecraft-82-build41-clean-dialog-no-translator-1280.png`.

- Build 42 (old ZIP names and library Clean names): preview browser,
  Chromium 159 on a static host, browser mode, at 1280 x 860. Old ZIP names:
  made stored archives without the UTF-8 flag (file header and central
  directory cleared) read `請求書 2024年3月.pdf` (Shift-JIS), `下载文件.zip`
  (GBK), `資料夾/說明.txt` (Big5), `사진/파일.txt` (EUC-KR) and
  `Ångström.txt` (Windows-1252) through `FileCraftZip.read`; an uploaded
  `legacy-jp.zip` preview showed `請求書 2024年3月.txt`; `legacy-mix.zip`
  (GBK folder and file, Windows-1252 file) showed `報告/`,
  `報告/下載檔案.zip` and `café résumé.txt`, and its Convert tab offered
  `New ZIP with clean file names` (`3 of 3 names inside change …`) and
  `New ZIP with English file names (translated on this device)`. Library
  Clean names with an in-page OPFS folder `B42 Folder` (files
  `請求書 2024年3月.txt`, `café résumé.txt`, `报告.txt`, `ok.txt`, folders
  `bao gao.txt` and `資料` with `説明 1.txt`, `notes.txt`): **Clean names…**
  dialog `4 of 7 file names will change in the folder on disk.` with rows
  `café résumé.txt → cafe resume.txt`, `报告.txt → bao gao (2).txt`,
  `請求書 2024年3月.txt → qing qiu shu 2024 nian 3 yue.txt`,
  `資料/説明 1.txt → 資料/shuo ming 1.txt`; **Rename 4 files** gave toast
  `Renamed 3 files in B42 Folder.` and one earlier partial result in the
  first run (a path bug for top-level files, fixed), then all files in the
  OPFS folder had the new names with the same contents, the old names were
  gone, the `.filedb.json` file in the folder had the new `relPath` values,
  and the library rows showed the new names. A second OPFS source `B42 Words`
  (`請求書.txt`, `報告.pdf`, `写真.png`) with a made `Translator` stub:
  English letters gave `xie zhen.png`, `bao gao.pdf`, `qing qiu shu.txt`;
  English words gave `Photo.png`, `Report.pdf`, `Invoice.txt`; **Rename 3
  files** gave toast `Renamed 3 files in B42 Words.` and the folder held
  `Invoice.txt=invoice`, `Photo.png=png`, `Report.pdf=report`; reopening the
  dialog said `All 3 file names are already clean.` with the Rename button
  disabled. No page errors (only the expected `/api/health` 404 from the
  static host). Screenshots viewed:
  `shots/filecraft-83-build42-lib-clean-dialog-1280.png`,
  `shots/filecraft-84-build42-lib-after-clean-1280.png`.

- Build 43 (What-is-where): preview browser, Chromium on a static host,
  browser mode, 400 px wide. Two made named databases `B43 Alpha`
  (`b43-alpha`) and `B43 Beta` (`b43-beta`); case files `notes.txt`,
  `plan.txt` and folder `Trip` (`day1.txt`, `day2.txt`) with made
  `DataTransfer` files. Putting `notes.txt` in `B43 Alpha`, then in
  `B43 Beta`, gave two chips `in "B43 Alpha"` and `in "B43 Beta"` on its
  row and one `notes.txt` source in each database; reload kept both chips.
  Inner file `day1.txt` got both chips too, and folder `Trip` put in
  `B43 Alpha` twice kept one `Trip` source (the old copy was deleted).
  The right-click menu showed `IN DATABASES · REMOVE ONE STORED COPY` with
  `Remove from "B43 Alpha"` and `Remove from "B43 Beta"`.
  `Remove from "B43 Alpha"` gave toast `Removed 1 stored copy from
  "B43 Alpha".`, the row kept only `in "B43 Beta"`, and `B43 Alpha` had
  no `notes.txt` source. `Delete everywhere` on `plan.txt` (in both
  databases) asked `Delete everywhere? "plan.txt" will be removed from
  Case files. Stored copies are deleted from "B43 Alpha", "B43 Beta".
  Files and folders on disk do not change. This cannot be undone.`, then
  removed the row and both sources with toast `Deleted everywhere:
  removed 1 from Case files, deleted 2 stored copies.`; on inner file
  `day1.txt` it deleted both stored copies and kept the row. Emptying
  `B43 Beta` took its chip off `notes.txt` and put it back to `Temp`. Two
  selected rows (a `notes.txt` row and folder `Trip`) gave `Delete
  everywhere (2 items)` and the confirm text `2 items will be removed from
  Case files.`; both rows and the `Trip` source were removed. A stored copy
  whose source was already deleted gave toast `The stored copy is not in
  "B43 Alpha" now.` and lost its chip. A made legacy Temp record
  (`savedTo`/`savedSlug`, no source id) got the chip `in "B43 Alpha"` after
  reload; `Remove from "B43 Alpha"` found the one `notes.txt` source by
  name and deleted it. A made legacy folder record with string
  `savedPaths`/`savedFiles` values showed chips on its subfolder and file
  after reload; a legacy string record with no slug found its database by
  name (`B43 Alpha`) and removed the source; a legacy mark with no matching
  source gave toast `Could not remove from "B43 Beta": The stored copy is
  not in "B43 Beta" now. Look for it in the File library.` and cleared the
  chip. No page errors (only the expected `/api/health` 404 from the static
  host). Screenshots viewed:
  `shots/filecraft-85-build43-multi-db-menu-1280.png`,
  `shots/filecraft-86-build43-multi-db-chips-1280.png`.

- Build 44 (Home button): preview browser, Chromium on a static host, browser
  mode. The top bar showed `Home` first. With 5 rows in Case files, pressing
  `Home` hid the workspace and showed the start screen with `Case files (5)`;
  pressing `Case files (5)` showed the workspace again with the same 5 rows and
  chips (`Temp`, `in "B43 Beta"`, `in "B43 Alpha"`), and a row could be selected
  again. Opening the File library and then pressing `Home` closed the library
  and showed the start screen. Adding a made file `home44.txt` while on the
  start screen opened the workspace with 6 rows. No page errors. Screenshot
  viewed: `shots/filecraft-87-build44-home-1280.png`.

- Build 45 (Use this database, go Home): preview browser, Chromium on a static
  host, browser mode, databases Temp (active), B43 Alpha and B43 Beta. File
  library → **Database files…** showed Temp with tags `MASTER DB` and `in use`
  and no Use button, and B43 Alpha and B43 Beta with a primary `Use this
  database` button. Pressing `Use this database` on B43 Alpha closed the dialog
  and the library, showed the Home screen with `Case files (6)`, the bar
  `Active database: "B43 Alpha" · this browser · 2 sources · 2 files · 8 bytes ·
  Temp items: 3 (kept in this browser)` and toast `Using database "B43
  Alpha".`; the stored database was `b43-alpha`. The `Databases…` menu on the
  Home bar showed `IN USE (ACTIVE) ✓ "B43 Alpha"` and `USE THIS DATABASE · GO
  TO HOME` with `Use "B43 Beta" · 2 sources · 2 files`; pressing it kept Home,
  set the bar to `Active database: "B43 Beta"` and toast `Using database "B43
  Beta".` From the Case files workspace, `Databases…` → `Use "B43 Alpha"` went
  to Home with `Case files (6)`, the bar on `B43 Alpha` and toast `Using
  database "B43 Alpha".` No page errors. Screenshots viewed:
  `shots/filecraft-88-build45-db-list-use-1280.png`,
  `shots/filecraft-89-build45-db-menu-use-1280.png`.

- Build 46 (database menu on the main page): preview browser, Chromium on a
  static host, browser mode, databases Temp, B43 Alpha (active) and B43 Beta.
  The bar on the workspace showed `Database` with options `Temp — this browser
  (Chrome-LUXU)`, `B43 Alpha`, `B43 Beta` and selected `B43 Alpha`. Picking
  `B43 Beta` kept the workspace, set the bar `Active database: "B43 Beta" · this
  browser · 2 sources · 2 files · 16 bytes · Temp items: 3 (kept in this
  browser)` and toast `Using database "B43 Beta".` On the Home screen, picking
  Temp kept Home (`Case files (6)`) with the bar `Active: Temp — this browser
  (Chrome-LUXU) · this browser · 3 temp items kept in this browser…` and toast
  `Using database "Temp — this browser (Chrome-LUXU)".`; picking `B43 Alpha`
  kept Home with the bar `Active database: "B43 Alpha" …`. No page errors.
  Screenshot viewed: `shots/filecraft-90-build46-home-db-switch-1280.png`.

- Build 47 (file explorer tools in File library Browse): preview browser,
  Chromium on a static host, browser mode, Temp database, source `B42 Folder`
  (folders `bao gao.txt` with `inner.txt`, `資料` with `notes.txt`; files `bao
  gao (2).txt`, `cafe resume.txt`, `ok.txt`, `qing qiu shu 2024 nian 3 yue.txt`). The row under the folder path had `← Back`, `Forward
  →`, `Up ↑` (all disabled at the source root), `Filter in this folder`, the
  sort list (`name`, `name-desc`, `size`, `size-asc`, `newest`, `oldest`,
  `type`, value `name`) and `Select all shown`. Sort `Name Z–A` gave folders
  `資料`, `bao gao.txt` and files `qing qiu shu 2024 nian 3 yue.txt`, `ok.txt`,
  `cafe resume.txt`, `bao gao (2).txt`, and stored `name-desc`; `Largest
  first` gave files `qing…`, `cafe resume.txt`, `bao gao (2).txt`, `ok.txt`;
  `Type` and `Name A–Z` kept the name order. Filter `bao` showed folder `bao
  gao.txt` and file `bao gao (2).txt` with meta `4 of 4 files shown · 2
  folders · filter "bao": 2 of 6 shown`; `zzz` showed `No files or folders in
  this folder match "zzz".`; Esc in the filter box cleared it. Opening folder
  `資料` gave path `B42 Folder/資料` with Back and Up on; Up went to `B42
  Folder` (Back on, Forward off); Back went to `資料` (Forward on); Forward
  went to `B42 Folder`; Alt+Left, Alt+Up and Alt+Right did the same. `Select
  all shown` checked 6 rows (`6 selected`); Esc cleared the selection; a
  normal check on row 1 then Shift+click on row 3 checked rows 1–3 (3
  selected); Ctrl+A checked all 6; with filter `bao`, Select all shown checked
  only the 2 rows shown. Dblclick on the `bao gao.txt` folder row opened
  `B42 Folder/bao gao.txt` (`inner.txt`); dblclick on the `ok.txt` file row
  closed the library and opened `ok.txt` in FileCraft (`TXT ok.txt · Plain
  text · text/plain · 2 bytes`). No page errors. Screenshot viewed:
  `shots/filecraft-91-build47-lib-explorer-1280.png`.

- Build 48 (Master DB on browser open and close): preview browser, Chromium on
  a static host, browser mode, databases Temp (browser-chrome-luxu), B43 Alpha,
  B43 Beta. After open the Master was Temp and the bar said `Active: Temp — this
  browser (Chrome-LUXU)`. Picking B43 Beta in the bar gave `Active database:
  "B43 Beta"` with the Master still Temp. A reload (close and open) then gave
  Master `b43-beta`, active `b43-beta`, bar `Active: B43 Beta · this browser`,
  and the Database list put B43 Beta first. In the File library the Database
  list showed `B43 Beta (temp)`, **Set as master** was disabled, and the hint
  said `Using "B43 Beta". Saved in this browser as the Temp store.`. Switching
  the File library Database list to B43 Alpha and reloading gave Master
  `b43-alpha`, active `b43-alpha`, bar `Active: B43 Alpha`. Picking Temp in the
  bar and reloading gave Master `browser-chrome-luxu`, active Temp and
  `Active: Temp — this browser (Chrome-LUXU)` again. Screenshot viewed:
  `shots/filecraft-92-build48-master-db-1280.png`.

- Build 49 (short old ZIP names; Clean names inside ZIP archives): `npm test` 79
  pass (7 new tests in `test/zip.test.js`: half-width `ｶﾀｶﾅ.txt` and `ｶﾀ.txt`,
  `차.txt`, `小.txt`, and archives `ｶﾀｶﾅ.txt` + `写真.txt`, `뭐.txt` +
  `사진/파일.txt`, `独独.txt` + `说明.txt`). A Node probe of 29 made single-entry
  archives in Shift-JIS, GBK, Big5, EUC-KR and Windows-1252 decoded 26 right
  (wrong singles: GBK `独.txt` → `ｶﾀ.txt`, `独独.txt` → `ｶﾀｶﾀ.txt`, EUC-KR
  `뭐.txt` → `构.txt`); 7 made multi-entry archives all decoded right. Preview
  browser, static host, browser mode, made OPFS linked folder `B49 CleanTest`
  (`請求書 2024年3月.txt`, `写真/ファイル 1.txt`, `ok.txt`, `資料.zip` with
  `説明.txt`, `資料/`, `資料/請求書 2024.pdf`, `ok.txt`): **Clean names…**
  showed `3 file names will change in the folder on disk, and 3 names inside 1 ZIP
  archive will change.`, rows `写真/ファイル 1.txt → 写真/fairu 1.txt`, `請求書
  2024年3月.txt → qing qiu shu 2024 nian 3 yue.txt`, `資料.zip → zi liao.zip`
  with sub-rows `› 説明.txt → shuo ming.txt`, `› 資料/ → zi liao/`, `› 資料/
  請求書 2024.pdf → zi liao/qing qiu shu 2024.pdf`. Rename gave toast `Renamed 3
  files in B49 CleanTest. Changed 3 names inside the archives.`; the OPFS folder
  then held `写真/fairu 1.txt`, `ok.txt`, `qing qiu shu 2024 nian 3 yue.txt`
  (7 bytes, text `invoice`), `zi liao.zip` (456 bytes) with entries `shuo ming.txt`
  (`read me`), `zi liao/`, `zi liao/qing qiu shu 2024.pdf` (`%PDF-fake`), `ok.txt`.
  A second source `B49 ZipOnly` (`archive.zip` with `説明.txt`, `写真.png` and
  `notes.txt`): dialog showed `2 names inside 1 ZIP archive will change.` and
  `archive.zip → archive.zip` with sub-rows; Rename gave toast `Rewrote 1 ZIP
  archive in B49 ZipOnly. Changed 2 names inside the archives.`; `archive.zip`
  then held `shuo ming.txt` (`read me`) and `xie zhen.png` (PNG bytes 137 80 78 71).
  Screenshot viewed: `shots/filecraft-93-build49-clean-archives-1280.png`.
  Real English words: on the static host `Translator` exists, `Translator.availability
  ({ sourceLanguage: 'ja', targetLanguage: 'en' })` said `downloadable`, and a
  `Translator.create` call stayed pending for more than 60 s with no download-progress
  events and no translation resource request; so real English words were not seen.

- Build 53 (Add folder loads all files): `npm test` 94 pass (no new unit tests). Preview
  browser, static host, made OPFS databases: the browser-mode panel showed **Add folder…**,
  **Link folder…** and **Add files…** with the new hint text; **Add folder…** routed to the
  folder chooser input (`fc-lib-folder`); a made **Link folder…** picker error
  (`SecurityError`) showed the panel text `This browser will not link that folder: it blocks
  Desktop, Documents, Downloads, the home folder and system folders for linking. Press Add
  folder… instead. It loads all the files it can read.`, the toast `This browser blocked
  that folder for linking. Press Add folder… to load all its files instead.`, and opened the
  folder chooser at once; a normal cancel (`AbortError`) showed nothing and opened nothing.
  A made folder `Desktop` (`notes.txt`, `desktop.ini`, `.hidden.txt`, `Sub/deep.txt`, set on
  the folder input with `webkitRelativePath`) added the source `Desktop` (toast `Added
  "Desktop" to database "B51 Empty" (4 files). No database file was written into the folder
  in this mode.`); Browse showed folder `Sub` and files `.hidden.txt`, `desktop.ini`,
  `notes.txt`; `Sub` showed `deep.txt`; the source bar said `In this browser · files kept in
  browser storage · 4 files · 50 B`. After a fresh page load, `Desktop` still listed all 4
  files, `readFile` on `notes.txt` returned 13 bytes (`hello desktop`), and **Open** showed
  the toast `Opened notes.txt in FileCraft`. Screenshot viewed:
  `shots/filecraft-101-build53-add-folder-all-files-1280.png`.

- Build 58 (links to get each API key): `npm test` 95 pass (no new unit tests; the
  error-message test now checks the new Gemini HTTP 400 text); `check-types` 682 / 610 /
  72 / 0. Preview browser: **Language AI…** showed `Download Ollama`
  (https://ollama.com/download), `Download LM Studio` (https://lmstudio.ai/download) and
  `Download llama.cpp server` (https://github.com/ggml-org/llama.cpp/releases) on the
  local rows; with Google Gemini selected: `Get a Gemini API key at
  aistudio.google.com/apikey` (https://aistudio.google.com/apikey); Cloudflare Workers AI:
  `Create a Cloudflare API token` (https://dash.cloudflare.com/?to=
  /:account/settings/profile/api-tokens) and `step-by-step guide`
  (https://developers.cloudflare.com/workers-ai/get-started/rest-api/); Hugging Face:
  `Create a Hugging Face token` (https://huggingface.co/settings/tokens/new); every link
  had target `_blank` and rel `noopener noreferrer`. With a made `fetch` returning
  Google's HTTP 400 `API key not valid` body, **Test engine** showed `Google Gemini did
  not accept the API key (HTTP 400). Get a key at https://aistudio.google.com/apikey and
  paste it in Language AI…, then press Test engine. API key not valid. Please pass a
  valid API key.` Config reset afterwards. Screenshot viewed:
  `shots/filecraft-109-build58-api-links-1280.png`. Not checked (Build 58): opening the
  links in a real browser and creating a real key on each site; the link targets were
  read from the page only.
- Build 57 (custom ports for local LLMs): `npm test` 95 pass (1 new test in
  `test/ai.test.js`: bare port `9931` and `:9931` become `http://127.0.0.1:9931`, a
  custom llama.cpp address `9931` is probed and found, a bad saved Ollama port falls back
  to `http://127.0.0.1:11434/api/tags`, and `translate` posts to
  `http://127.0.0.1:9931/v1/chat/completions`); `check-types` 682 / 610 / 72 / 0.
  Preview browser, static host, made `fetch` returning models only at
  `http://127.0.0.1:9931/v1/models` and a chat reply at `.../v1/chat/completions`:
  **Language AI…** showed Address and Model boxes for all three local engines at once
  (`http://127.0.0.1:11434`, `:1234`, `:8080`); typing `9931` in the llama.cpp server
  Address box, picking it and pressing **Find local LLMs** called
  `http://127.0.0.1:9931/v1/models` (`http://127.0.0.1:11434/api/tags` and
  `http://127.0.0.1:1234/v1/models` for the others) and showed `Found at
  http://127.0.0.1:9931: qwen2.5-coder-7b` and filled Model; **Test engine** posted to
  port 9931 and showed `Test: 請求書 → Invoice`; **Save** gave `Language AI saved:
  English words use llama.cpp server (qwen2.5-coder-7b) at http://127.0.0.1:9931.`; after
  a page reload the config kept engine `llamacpp` at `http://127.0.0.1:9931`. Config reset
  to the browser translator after the check. Not checked (Build 57): a real llama.cpp
  server on port 9931 (the preview browser cannot reach 127.0.0.1; a made `fetch` stood
  in), private-network prompts in the user's browser, and other browsers.
- Build 56 (large files over 4 GB open and rename): `npm test` 94 pass (no new unit
  tests); `check-types` 682 / 610 / 72 / 0. Local server in Node with a made sparse
  4,831,838,208-byte file named `En nombre de otro.2026.DUB.NF.WEB-DLRip-AVC.x264.seleZen.mkv`
  (Matroska header at byte 0): scan finished ready with 2 files; the MKV row was
  `video/x-matroska`, kind `video`, size 4,831,838,208 and SHA-256
  `4ee14a5d…52d477c0`; `/api/files/:id` returned that size and SHA-256;
  `/api/files/:id/raw?head=1048576` returned 1,048,576 bytes with magic `1a 45 df a3`,
  `?head=16` returned 16 bytes, and a small text file still came back whole. Preview
  browser, static host, made `File` objects whose `size` reports 4,831,838,208 with a
  1 MB body: opening one in the viewer gave verdict `Matroska video · video/x-matroska ·
  4.50 GB`, default **Preview** with a `blob:` media source, Overview
  `Entropy 0.00 bits per byte · first 1.0 MB only`, `First bytes (of the first 1.0 MB)`,
  SHA-256/SHA-1/MD5/CRC32 `not calculated`, type fact `Read: First 1.0 MB of 4.50 GB`,
  Convert `No copies for this large file.`, and Hex `Page 1 of 1024` with the first-part
  note. The server-stream shape (made head URL and SHA-256 `abab…`) played from the
  remote URL and showed `The SHA-256 comes from the local server scan.` **Clean names…**
  listed the 4.50 GB file; **Save clean copies (ZIP)** stopped with `Could not save the
  ZIP: "En: nombre de*otro.2026.mkv" is 4.50 GB, larger than 256 MB…`; **Rename in Case
  files** renamed 2 items including the 4.50 GB MKV (sidebar `En nombre de otro.2026.mkv
  Matroska video · 4.50 GB`). File library **Open** on a 4.50 GB row in browser mode
  opened with 4.50 GB and a `blob:` media source; after a reload the same row said
  `Could not open the file: This large file is kept in this browser only while its folder
  is linked or the page stays open…`; **Add folder** of a 4.50 GB file made 0 full
  `arrayBuffer()` reads. Linked folder (made directory handle, session only): **Clean
  names** renamed the 4.50 GB file through `move()` with 0 byte-read calls and the row
  kept size 4,831,838,208; a file whose handle has no `move()` was written as a whole
  5-byte `Blob` under the new name; `openBlob` returned a 4.50 GB `File`. Test databases,
  temp items and handles were removed after the checks and the profile was put back on its
  master database `browser-chrome-luxu`. Screenshot viewed:
  `shots/filecraft-107-build56-big-mkv-1280.png`. Not checked (Build 56): a real >4 GB
  video played to the end in a browser (made files carry only 1 MB and do not play), the
  user's local server and own >4 GB file, Windows, other browsers (Firefox/Safari),
  `move()` on a real disk folder (a made handle stood in), a real browser folder chooser
  with a >4 GB file, and entry renames inside a >4 GB ZIP archive (not supported).
- Build 55 (Use database dialog with Make primary, refresh keeps the database in use):
  `npm test` 94 pass (no new unit tests); `check-types` 682 / 610 / 72 / 0. Preview browser,
  static host: **Use…** opened the dialog with `In use: b54-repro · primary (Master DB):
  b54-repro` and rows with counts, tags, **Make primary** and **Use**; **Use** on B51
  FilesTest with the primary box cleared switched to it (`sel` b51-filestest, saved active
  b51-filestest, primary stayed b54-repro, toast `Using database "B51 FilesTest". Its files
  are in the file tree.`); after a page reload the library opened B51 FilesTest; **Use** on
  B51 Empty with the box checked gave toast `Using database "B51 Empty". Its files are in
  the file tree. It is now the primary (Master) database.`, primary b51-empty, and a reload
  opened B51 Empty with its 5 files · 124 B. **Make primary** on Temp kept the current
  database and made Temp primary (`"Temp — this browser (Chrome-LUXU)" is now the primary
  (Master) database.`). With B51 FilesTest in use but not primary, its row button said
  **Make primary** and made it primary. The folder-database dialog showed the box `Make "B51
  FilesTest" the primary (Master) database` (checked); **Use database** loaded `FoundFolder`
  (2 files · 15 B) and a reload opened B51 FilesTest with `FoundFolder`. Test database and
  source removed after the checks. Screenshots viewed:
  `shots/filecraft-105-build55-use-dialog-1280.png`,
  `shots/filecraft-106-build55-found-primary-1280.png`. Not checked (Build 55): other
  browsers (Firefox/Safari), a full browser restart, a browser where site storage is off or
  cleared on close, Local server mode **Use…** dialog, and the user's own browser data.
- Build 54 (database found in a folder root, add new files, refresh scan, folder sizes):
  `npm test` 94 pass (no new unit tests). Preview browser, static host, made database file
  `FileCraft-testfolder-Chrome-TEST.filedb.json` in the root of made folder files on the
  folder input: the dialog `FileCraft database found` said `It holds the source TestFolder
  with 3 files (21 B)` and asked `Do you wish to use it?`; **Use this database** showed
  `Database: 3 files · 21 B.`, `Folder now: 3 files · 31 B.`, `New files: 1 (14 B) ·
  Changed: 1 (13 B) · Not in the folder now: 1 (5 B).` and the two boxes (add checked, scan
  unchecked). **Use database** with add checked: toast `Loaded "TestFolder" from
  FileCraft-testfolder-Chrome-TEST.filedb.json: 3 saved files plus 1 new file.`; source had
  4 files · 35 B (saved `notes.txt` 12 B, kept `old.txt`, new `newfile.txt` 14 B), folder
  `sub` showed `1 file · 4 B`, and `readFile` returned the saved bytes of `newfile.txt`,
  `notes.txt` and `sub/deep.txt`. Ticking **Refresh scan for changes** turned the add box off;
  **Use database** gave toast `Loaded "TestFolder" from FileCraft-testfolder-Chrome-TEST
  .filedb.json and refreshed the scan: 3 files, 1 new, 1 removed.`, 3 files · 31 B, `old.txt`
  dropped and `notes.txt` 13 B. **Cancel** closed the dialog and added nothing; **Add folder
  as a new source** added `TestFolder` with 3 files · 31 B and no database file in the
  index. Made in-page folder handle for **Link folder…**: the same dialog appeared, **Use
  database** added the new file and wrote `FileCraft-linkedfolder-Chrome-TEST.filedb.json`
  back (toast `… The database file in the folder is updated.`); the written snapshot had
  `library.totalBytes` 24, `folders` `docs` with `fileCount` 1 and `totalBytes` 6, and files
  with `size`; no other database file was made. Screenshots viewed:
  `shots/filecraft-102-build54-found-db-1280.png`,
  `shots/filecraft-103-build54-use-options-1280.png`,
  `shots/filecraft-104-build54-loaded-source-1280.png`. Not checked (Build 54): the real native
  folder chooser (made `File` objects with `webkitRelativePath` were set on the input), a real
  disk folder linked again with **Link folder…** (a made in-page handle was used), a folder
  whose database file has a different source name than the folder, dropped folders, Master
  copy files (`*.master.filedb.json`) in a folder root (not detected), Local server mode
  (browser mode only), Firefox/Safari.

- Build 52 (source right-click menus and remove validation): `npm test` 94 pass (no new
  unit tests). Preview browser, static host, made OPFS databases: right-click on a source in
  Sources opened the menu with Open source, Search this source, Rescan source, Pin to Quick
  access and Remove from here…; Remove from here… opened the dialog `Remove "Files"?`
  (`Database: B51 FilesTest · 2 files`) and Cancel kept the source; Remove source removed it
  (`Removed Files.`), kept the active source and its rows; the All sources menu had Search
  all sources and it listed q1.txt, q2.txt, readme.txt; Open source, Rescan source
  (`Scanning B51 Persist…`), Search this source (only.json) and Pin to Quick access
  (`Pinned "B51 Tree".`) worked; the pin right-click menu had Open pinned folder and Remove
  pin, and Remove pin took it off Quick access; the source bar Remove button opened the same
  dialog and Esc closed it; removing the active B51 Tree source gave the empty Browse panel
  with Add folder… and Add files… (toast `Removed B51 Tree.`); removing the non-active
  B51 Persist source while Search showed only.json kept B51 Notes and only.json. Screenshots
  viewed: `shots/filecraft-99-build52-source-context-menu-1280.png`,
  `shots/filecraft-100-build52-remove-source-validate-1280.png`.

- Build 51 (database selection shows files): `npm test` 94 pass (no new unit tests; the
  library view runs in the browser). Preview browser, static host, made OPFS databases:
  **File library** opened in **Browse** on its remembered source. Picking `B43 Alpha` and
  `B43 Beta` in the **Database** list landed in **Browse** at once with `plan.txt` and
  `notes.txt` shown. **Create and use** `B51 FilesTest` landed in **Browse** on the empty
  panel `No files yet in "B51 FilesTest"` with **Add folder…** and **Add files…** buttons.
  **Add files…** with two made `File` objects (`build.json`, `VERSION`, set on the input
  directly) gave the source `Files` and rows `build.json` and `VERSION` (toast `Added
  "Files" to database "B51 FilesTest" (2 files)`); with a typed name `B51 Notes` the source
  was `B51 Notes` with `only.json`. **Preview** on `build.json` showed the JSON text in
  the quick preview; **Preview** on `VERSION` opened (no text preview); a made nested
  source `B51 Tree` showed folders `Empty`, `Reports` and file `readme.txt`, and **Open
  folder** on `Reports` showed folder `2026`. **Database files… → Use this database** on
  `B51 FilesTest` closed the dialog, stayed in the File library (Home not shown), switched
  the database, and showed the `B51 Tree` rows. The top bar **Database** list to
  `B43 Beta` opened the File library with `notes.txt`; the **Use "B43 Alpha"** menu action
  opened it with `plan.txt`. Saved bytes: a new source `B51 Persist` in `B51 Empty` got
  `persist.json` (file id 4); after a fresh page load `readFile(4, 'b51-empty')` returned
  74 bytes of JSON, **Rescan** returned `status: ready` with 1 file, and **Open** opened
  `persist.json` in FileCraft (toast `Opened persist.json in FileCraft`). IndexedDB went
  from version 1 to 2 and the `filebytes` store exists. Screenshots viewed:
  `shots/filecraft-97-build51-db-files-tree-1280.png`,
  `shots/filecraft-98-build51-empty-db-1280.png`.

- Build 50 (Language AI): `npm test` 94 pass (15 new tests in `test/ai.test.js`:
  defaults and config, per-engine `canTranslate` and labels, reply cleanup, Ollama,
  LM Studio and llama.cpp chat requests, Gemini, Cloudflare (both reply shapes and
  the 403 error), Hugging Face (and the 402 message), error messages, `detectLocal`,
  Transformers.js language codes and `auto` model choice, Names using the chosen
  engine). Preview browser, static host, made endpoint under the preview address
  (`/mock-llm` with `/api/tags` and `/v1/chat/completions`; the preview browser could
  not reach `127.0.0.1` on this computer): **Language AI…** opened and looked for
  local LLMs; with Ollama selected and the made address typed in, **Find local LLMs**
  showed `Found at …/mock-llm: qwen2.5:3b, llama3.2:3b`, filled the model box with
  `qwen2.5:3b`, **Test engine** showed `Test: 請求書 → Invoice`, and **Save** gave
  `Language AI saved: English words use Ollama (qwen2.5:3b) at …/mock-llm.` A made
  OPFS folder `B50 English` gave the library Clean names note `English engine: Ollama
  (qwen2.5:3b) at …/mock-llm.`, and **English words** planned `写真/ファイル 1.txt →
  写真/File 1.txt`, `請求書 2024年3月.txt → Invoice March 2024.txt`, `資料.zip →
  Data.zip` with `› 説明.txt → Notes.txt`, `› 資料/ → Data/`, `› 資料/請求書 2024.pdf →
  Data/Invoice 2024.pdf`; Rename gave the toast `Renamed 3 files in B50 English.
  Changed 3 names inside the archives.`; the OPFS folder then held `写真/File 1.txt`,
  `ok.txt`, `Invoice March 2024.txt`, `Data.zip` with `Notes.txt` (`read me`),
  `Data/`, `Data/Invoice 2024.pdf` (`%PDF-fake`), `ok.txt`. Transformers.js: the
  module loaded from `cdn.jsdelivr.net` and `Xenova/opus-mt-ja-en` ran in the
  preview browser and returned `Bill` for `請求書`; through the dialog, with `auto`,
  **Test engine** showed `Test: 請求書 → Bill`, and a made OPFS folder `B50 WebAI`
  planned `請求書 2024年3月.txt → Request for a letter of request, March 2024.txt`
  and `請求書.txt → Requesting for Books.txt`. The large `m2m100_418M` model (about
  470 MB) did not finish in the preview browser and the tab stopped answering while
  it loaded (tried on the main thread and in the worker). Real API probes from the
  page with made keys: Gemini answered HTTP 400 `API key not valid`; Hugging Face
  answered HTTP 401 `Invalid username or password`; Cloudflare failed before an
  answer (OPTIONS from the VM returned 405 with no CORS headers). Local LLMs on
  `127.0.0.1` were not reached from the preview browser. Engine set back to Browser
  translator: toast `Language AI saved: English words use the browser built-in
  translator.` Screenshots viewed: `shots/filecraft-94-build50-language-ai-1280.png`,
  `shots/filecraft-95-build50-english-words-ollama-1280.png`,
  `shots/filecraft-96-build50-transformers-1280.png`.

Not checked: the native file-picker dialog (files were given to the input
directly); opening `index.html` with `file://` (use the local server); other
browsers than Chromium; .pptx/.odp/.odt/.rtf/.doc previews in the browser (the
shared CraftWorks reader handles them, but only DOCX, XLSX and EPUB were tried);
very large files over a few hundred MB; encrypted ZIPs and Office files. For
Build 30, a real browser folder picker was not used (a directory handle was
made in the page), no database file was written to a real folder on disk, and
a picked folder was not kept across a browser restart; browser mode was tried
in Chromium only and has no OCR. For Build 31, the browser download event for
CSV/JSONL export did not fire in the preview (the Blob and anchor click were
seen); nested browser pulls used an in-page directory handle, not a real
folder. For Build 35, real QNAP/NAS shares, mapped Windows drives and synced OneDrive
or Google Drive accounts were not used (local folders stood in for them);
Windows network paths (`\\QNAP\share`) and drive letters were not tried on this
Linux test machine; first-run setup was checked with fresh server data folders
and made home folders, not with an old FileCraft data folder; first-run runs
only in Local server mode (browser mode is unchanged). For Build 36, the mix-up was found from the button label and browser-mode checks; the user's own browser data was not available. The preview browser download event for Save copy did not fire (the export text and the toast were seen). For Build 37, the old-database note was checked in browser mode only; Local server mode uses the same toast and hint code but was not run. For Build 38, the native browser directory picker for Add folder to database… (in this browser) was not used; the hidden folder input fallback was tested. Real OneDrive folders were not opened in the test; synthetic folders with the same tree shape were used. For Build 39, the real browser leave-page dialog was not shown by the test browser (a beforeunload event was sent in the page and came back cancelled only while temp items existed); the real browser context menu on a text field or a picture is replaced only on the case files tree, folder view rows and the sidebar; the keyboard checks ran in the preview browser only. For Build 40, the native folder picker was not used (a made folder with `webkitRelativePath` stood in for it); folders over 4,000 files or 400 MB were not tried; closing and reopening a whole browser was not tried (page reload was used); the download event for Save a copy did not fire in the preview (the message named the file); the old `My browser (TAG)` name was made by changing the IndexedDB record directly, not by an older install; the user's own browser data was not available. For Build 41, English words were tested with a made translator stub only: the real built-in translator in the preview browser reported "downloadable" and did not finish the model download; kanji outside the common Unicode set, other translated names than the stub returned, folders or new ZIPs over the 700 MB limit, and real ZIPs with old non-UTF-8 entry names were not tried; the real download of `clean-file-names.zip` was checked from the captured Blob, not from the Downloads folder. For Build 42, old ZIP name decoding was checked with made archives in Shift-JIS (CP932), GBK, Big5, EUC-KR and Windows-1252 only: very short names that are valid in more than one encoding can decode to the wrong text (for example half-width `ｶﾀｶﾅ.txt` or a single Korean syllable like `차.txt`), and CP949-only names, GB18030 four-byte names, UTF-8 names without the flag and other legacy encodings were not tried; library Clean names ran with an in-page OPFS folder handle, so the real browser folder picker, the real write-permission prompt, denied write permission, a folder that changes during the rename and a real disk folder were not tried; Local server mode, pulled sources and session-only sources do not show the button. For Build 43, What-is-where was checked in browser-mode databases with made files only: Local server mode (the same `DELETE /api/libraries/:id?db=` route), real disk folders, uploaded sources and pulled sources were not run; browser-mode stored copies come from in-page memory files and do not survive a reload of the library; old saved marks without a source id were made by writing Temp records directly, not by an older install; a chip on a file in two databases whose copy was deleted in another tab was not tried; a full browser restart with multi-database marks was not tried (reload was used). For Build 44, the Home button was checked in the preview browser only (not other browsers, not with the keyboard only). For Build 45, Use this database was checked in browser mode only; Local server mode (same switch code) was not run, and switching while a folder copy, scan or OCR job runs was not tried. For Build 46, the database menu was checked in browser mode only, with three databases (Temp and two named databases); Local server mode was not run. For Build 47, the explorer tools were checked in browser mode only: Local server mode (the same browse call with a new SQL ORDER BY for the sort list) was not run, the filter works on the files loaded so far (Load more loads the next page of the sorted list), and Newest/Oldest were not checked with two files of different dates in one folder. For Build 48, closing the browser was done with page reloads on a static host (which fire pagehide and beforeunload), not by fully quitting and restarting the browser; a crash or killed tab does not run the close save; Local server mode has no Master DB choice and was not run. For Build 50, a real Ollama, LM Studio or llama.cpp server on this computer was not reached (the preview browser could not reach 127.0.0.1; CORS and the browser private-network permission were not tried), and `detectLocal` was checked against a made endpoint and in Node only; the made Ollama endpoint returned fixed English names, so translation quality was not judged; real Google Gemini and Hugging Face keys with credits were not tried, and Cloudflare Workers AI cannot be called from the browser (no CORS) so that engine is settings only; the Transformers.js `auto` model was checked for Japanese only, the large m2m100_418M model and other languages were not, offline use after the cache was not checked, and the `.click()` on **Test engine** through Playwright did not always set a message (the button worked from the page script); browser OCR with Tesseract.js was not added. For Build 53, the native folder chooser dialog was not used (made `File` objects with `webkitRelativePath` were set on the input directly), the real Chromium "contains system files" block was not triggered end to end (the error path was checked with a made `SecurityError` from a stub `showDirectoryPicker`), and a real Desktop/Documents/Downloads/home folder, very large folders and other browsers (Firefox, Safari) were not tried. For Build 52, the source and pin menus were opened with made `contextmenu` events in the preview browser (not a real mouse or touch right-click on every OS), Local server mode and pulled sources were not run, a right-click while a scan or OCR job runs was not tried, and the menus were checked in Chromium only. For Build 51, the native file picker for **Add files…** was not used (made `File` objects were set on the input directly in the page), Local server mode **Add files…** and **Choose folder…** uploads were not run, a real OS drag and drop of single files was not tried, browser storage quota limits for the saved file bytes were not tried, and a full browser restart was not tried (page reload was used). For Build 49, the short-name rules were checked with made archives only: a lone short name valid in more than one encoding can still come out wrong (GBK `独.txt` read as `ｶﾀ.txt`, `独独.txt` as `ｶﾀｶﾀ.txt`, EUC-KR `뭐.txt` as `构.txt`); CP949-only names, GB18030 four-byte names, UTF-8 names without the flag and other legacy encodings were not tried; Clean names inside ZIP archives ran on an OPFS folder handle, not a real disk folder picked with the browser picker; password-protected archives, the 512 MB unpack limit and a single entry over 200 MB inside an archive were not tried in the preview; real English words through the built-in translator were tried again and the model download did not start or finish. For Build 34, HTTP downloads were tried against a local Range test server only
(not other sites on the internet); resume after a server restart was checked in
the direct manager test, not by stopping and starting the server; download
speed was not measured; the browser-extension handoff and torrent/magnet
features were not added. For Build 33, Preview showed a picture only by code path (test files were text
and data); drag reorder used a made drag event; tabs and pins were checked in
Chromium only; Quick search file results open in FileCraft, not in the library.
For Build 32, folder database file checks in the browser used an
in-page directory handle, not a real folder on disk; the preview browser
download event did not fire for Save copy and the HTML report (the Blob and
anchor click were seen); snapshot compare checks file names and sizes between
snapshots, not an NTFS changelog; desktop TreeSize features (NTFS/MFT scan,
shell integration, Recycle Bin, secure delete, scheduled scans, email) were not
added. For
Build 3, real files made by other apps (Krita, Nikon, AVCHD) were not tried, and
the 600 × 900 layout was not checked again. For Build 8, real files from
ASP/ASP.NET, Stata, RealPlayer, BinHex and ARC tools were not tried, and the
app picks for the 7 added names were not checked with those apps. For
Build 9, real files from Outlook, DICOM, Rhino, CATIA, Ableton, FL Studio,
Audacity and other tools were not tried; the Build 9 files were made in the
browser from the test samples, and the app picks for the 67 added names were
not checked with those apps. For Build 10, real files from SPSS, Minolta
cameras, QGIS, Finale, FL Studio and other tools were not tried; the Build 10
files were made in the browser from the test samples (the XLSB file was a
small stored ZIP), and the app picks for the 30 added names were not checked
with those apps. For Build 11, real Windows, macOS and Vim system files were
not tried; the Build 11 files were made in the browser from the test samples,
and the app picks for the 20 added names were not checked with those apps. For
Build 12, real camera RAW files, game ROMs, Amiga and MAME disk images, OneNote
files and files from Visio or Thunderbird were not tried; the Build 12 files
were made in the browser from the test samples, and the app picks for the 40
added names were not checked with those apps. For Build 13, real Kodak,
Mamiya and Hasselblad RAW files, game ROMs, Amiga/Apple II/ZX Spectrum disk
images, Outlook templates, Visio stencils and Shapefiles were not tried; the
Build 13 files were made in the browser from the test samples, and the app
picks for the 27 added names were not checked with those apps. For Build 16,
only made HTML pages were tried; HTML pages that get styles or pictures from
the web were not tried, and real pages saved from browsers were not tried. For
Build 17, the wrong-name check was tried with made samples for every catalog
name and 13,982 sample/name pairs; real files renamed to a wrong type in
other apps were not tried. For Build 20, ZIP entries larger than 200 MB
were not tried. For Build 18, only made sample files (text, HTML,
PDF and a PNG receipt) were tried; real Word/Excel/EPUB files, real scanned
PDFs, real Google Drive or OneDrive sync folders, the Tesseract command-line
program and Poppler's `pdftoppm` were not tried (OCR was tried with the
`tesseract.js` package on the PNG receipt, and PDF OCR with a stand-in
engine). A real folder drag from the operating system was not tried; the drop
was sent as synthetic drop entries. For Build 21, an operating-system folder
drag onto the file detective was not tried (Build 21 and Build 22 used
synthetic folder entries). Folders with many thousands of files were not
tried. The browser download dialog for the two
export links was not observed in the cloud browser; the export requests were
checked directly (status, headers, rows and text). Real folders with many
thousands of files were not tried.

## Credits

- Han readings in `js/names-han.js` (pinyin and Japanese on readings for 18,816
  common Han characters): the Unicode Han Database (Unihan),
  https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip, © Unicode, Inc.,
  under the Unicode License v3.0. Generated by `tools/build-names-han.py`.
- Common character tables in `js/zip-legacy.js` (1,000 Simplified Han, 1,000
  Traditional Han and 1,000 Hangul syllables, for old ZIP name decoding):
  the Tesseract langdata unigram frequency lists,
  https://github.com/tesseract-ocr/langdata, under the Apache License 2.0.
  Generated by `tools/build-zip-legacy.py`.
- `js/vendor/craftworks-import.js` — CraftWorks Standalone File Readers v1.9
  (MIT), by the author of this workspace. Unchanged copy.
- Chromaprint fingerprint (AcoustID lookup; vendored in `js/vendor/chromaprint/`
  as `index.js`, `chromaprint.js`, `chromaprint.wasm` and `LICENSE.md`, loaded
  only when you select **AcoustID** on a row): `@unimusic/chromaprint`
  0.1.4 (MIT), by UniMusic-app,
  https://github.com/UniMusic-app/unimusic-chromaprint, which wraps AcoustID
  Chromaprint. The AcoustID web API is at https://acoustid.org.
- Apps that open each type (supported rows): the public gist [Interactive
  Guide to File Extensions: Descriptions & Tools](https://gist.github.com/madhurimarawat/f30f48d700a45f397b55f64adf841536)
  by madhurimarawat. Data only; cleaned (no emoji, no backticks).
- 7 added names and their descriptions (ASP, ASPX, ARC, HQX, RA, SND, DTA): the
  GeeksforGeeks page [File Formats with Types and
  Extensions](https://www.geeksforgeeks.org/techtips/list-of-file-formats/).
  The signatures were checked with `file(1)` in this workspace.
- 67 added names and their short notes (Build 9): the Wikipedia page [List of
  file formats](https://en.wikipedia.org/wiki/List_of_file_formats). The
  signatures for LNK, DCM, SHP, EVTX, PST/OST, ANI, SF2, ICM and BAM were
  checked with `file(1)` in this workspace.
- 30 added names and their short notes (Build 10): the Library of Congress
  page [Alphabetical List of Format Descriptions](https://www.loc.gov/preservation/digital/formats/fdd/browse_list.shtml).
  The signatures for DPX, LAS, U3D, NSV, SAV and TNEF were checked with
  `file(1)` in this workspace.
- 20 added names and their short descriptions (Build 11): the file-extensions.org
  page [System file](https://www.file-extensions.org/file-types/system-files).
  The signatures for PF, MDMP, KDMP, BOM, SWP, regf, bplist and OLE were
  checked with `file(1)` in this workspace.
- 40 added names and their short descriptions (Build 12): the file-extensions.org
  [file-type lists](https://www.file-extensions.org/file-types). The signatures
  for 8SVX, RMID, IVF, NES, ADF, CHD, AAB, APPXBUNDLE and MAB, and the text
  headers for CCD, IDX and ar, were checked with `file(1)` in this workspace.
- 27 added names and their short descriptions (Build 13): the same
  file-extensions.org [file-type lists](https://www.file-extensions.org/file-types).
  The signatures for DSDIFF, DMS, 2IMG, TZX, GBA, QCOW v1, WIM and Shapefile
  were checked with `file(1)` in this workspace.
- Project license: MIT (Build 14). The public repository is
  [xoxide101/filedetective](https://github.com/xoxide101/filedetective) and the
  live app is [xoxide101.github.io/filedetective](https://xoxide101.github.io/filedetective/).
- `js/vendor/pdf.min.js`, `js/vendor/pdf.worker.min.js` — pdf.js
  (Apache-2.0), Mozilla Foundation. Unchanged copy.
- Design research for Build 18 (comparison only, no code): [TreeSize Pro](https://www.jam-software.com/treesize_pro),
  [WizTree](https://diskanalyzer.com/), [Everything](https://www.voidtools.com/),
  [DocFetcher](https://docfetcher.sourceforge.io/), [Recoll](https://www.recoll.org/)
  and [Paperless-ngx](https://docs.paperless-ngx.com/).
- OCR uses [Tesseract](https://github.com/tesseract-ocr/tesseract) when it is
  installed on this computer, or the optional `tesseract.js` package (not
  vendored). Scanned PDF pages use Poppler's `pdftoppm`. SQLite FTS5 is part
  of SQLite; `node:sqlite` is part of Node.
- Everything else in this folder is new for FileCraft.
